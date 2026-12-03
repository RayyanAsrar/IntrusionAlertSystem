import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import express from 'express';
import { config } from '../config.js';
import { Device, Event, Photo } from '../models/index.js';
import { SENSORS, EVENT_TYPES } from '../models/Event.js';
import { PHOTO_REASONS } from '../models/Photo.js';
import { scheduleAlert } from '../services/alerts.js';
import { scheduleRecognition } from '../services/recognition.js';
import { deviceAuth } from '../middleware/deviceAuth.js';
import { deviceLimiter } from '../middleware/rateLimit.js';
import { emit } from '../realtime.js';
import { publishDeviceStatus } from '../services/deviceStatus.js';
import { eventItem, photoItem } from '../services/shapes.js';

export const deviceRouter = express.Router();

// Applied per route, not router.use(): this router is mounted at /api, and a router-level guard would also demand the
// device key from every dashboard route. Order matters: rate-limit first (cheap), then auth, then parse the body.
const deviceGuard = [deviceLimiter, deviceAuth];

const bad = (message) => Object.assign(new Error(message), { status: 400 });
const isObj = (b) => b && typeof b === 'object' && !Array.isArray(b);

function checkDeviceId(id) {
  if (typeof id !== 'string' || !config.DEVICE_IDS.includes(id)) {
    throw bad(`deviceId must be one of: ${config.DEVICE_IDS.join(', ')}`);
  }
}

// Every sign of life updates lastSeen, and the dashboard hears about it (a failure to emit never fails the board's request).
export const touchDevice = async (deviceId, fields = {}) => {
  const device = await Device.findOneAndUpdate(
    { deviceId },
    { $set: { ...fields, lastSeen: new Date() } },
    { upsert: true, returnDocument: 'after' }
  );
  try { publishDeviceStatus(deviceId, device); } catch (e) { console.error('device:status emit failed:', e.message); }
  return device;
};

// Same rule for event/photo pushes: the dashboard is an observer and must never break device traffic.
const safeEmit = (name, payload) => {
  try { emit(name, payload); } catch (e) { console.error(`${name} emit failed:`, e.message); }
};

deviceRouter.post('/heartbeat', deviceGuard, express.json({ limit: '2kb' }), async (req, res, next) => {
  try {
    const { deviceId, rssi, state, reset } = isObj(req.body) ? req.body : {};
    checkDeviceId(deviceId);
    if (typeof rssi !== 'number' || !Number.isFinite(rssi) || rssi < -120 || rssi > 0) {
      throw bad('rssi must be a number between -120 and 0');
    }
    if (typeof state !== 'string' || state.length === 0 || state.length > 32) {
      throw bad('state must be a non-empty string of at most 32 characters');
    }
    if (reset !== undefined && typeof reset !== 'boolean') throw bad('reset must be a boolean');
    // reset:true = the board just booted (or re-armed itself): a reboot always means armed, so forget any 'disarmed'.
    const device = await touchDevice(deviceId, { rssi, state, ...(reset ? { desired: 'armed' } : {}) });
    // The reply is how the S3 hears arm/disarm: it polls, so the server never needs the board's IP.
    res.json({ ok: true, lastSeen: device.lastSeen, desired: device.desired });
  } catch (e) {
    next(e);
  }
});

deviceRouter.post('/events', deviceGuard, express.json({ limit: '2kb' }), async (req, res, next) => {
  try {
    const { deviceId, sensor, type } = isObj(req.body) ? req.body : {};
    checkDeviceId(deviceId);
    if (!SENSORS.includes(sensor)) throw bad(`sensor must be one of: ${SENSORS.join(', ')}`);
    if (!EVENT_TYPES.includes(type)) throw bad(`type must be one of: ${EVENT_TYPES.join(', ')}`);
    let event = await Event.create({ deviceId, sensor, type });
    let claimed = null; // the earlier photo this event pairs with, if any

    // The CAM can finish its upload before this POST arrives (no TLS/base64 any more), so pair in this
    // direction too: claim the newest unpaired 'trigger' photo from the last few seconds.
    if (type === 'tripped') {
      const photo = await Photo.findOneAndUpdate(
        { reason: 'trigger', eventId: null, createdAt: { $gte: new Date(Date.now() - PHOTO_FIRST_WINDOW_MS) } },
        { $set: { eventId: event._id } },
        { sort: { createdAt: -1 }, returnDocument: 'after' }
      );
      if (photo) {
        claimed = photo;
        event = (await Event.findOneAndUpdate(
          { _id: event._id, photoId: null },
          { $set: { photoId: photo._id } },
          { returnDocument: 'after' }
        )) ?? event;
      }
    }
    await touchDevice(deviceId);
    res.status(201).json(event);
    // event.photoId is set if this event just claimed a photo that arrived first; the client then drops that photo's own row.
    safeEmit('event:new', eventItem(event, claimed));
  } catch (e) {
    next(e);
  }
});

// ---- Photos -------------------------------------------------------------
// Raw JPEG body (no base64, no multipart): the CAM just POSTs the bytes it already has.
// Photo arrives after its event: look back this far. Kept short on purpose. The CAM allows one photo per 30 s, so a trip
// inside that cooldown leaves an event with no photo for good; with a 30 s window the NEXT trip's photo, arriving a few ms
// before its own event, grabbed that older photo-less event instead (seen on real hardware). Real photos land within ~1 s
// of their event; 10 s leaves room for a slow upload, and a later one shows up as a flagged unpaired trigger photo.
const ATTACH_WINDOW_MS = 10_000;
const PHOTO_FIRST_WINDOW_MS = 10_000; // event arrives after its photo: look back this far
const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff]);

deviceRouter.post(
  '/photos',
  deviceGuard,
  (req, res, next) => {
    // Reject wrong content types before reading any body.
    if (!req.is('image/jpeg')) return next(Object.assign(new Error('Content-Type must be image/jpeg'), { status: 415 }));
    next();
  },
  express.raw({ type: 'image/jpeg', limit: '1mb' }),
  async (req, res, next) => {
    let filePath;
    try {
      const deviceId = req.query.deviceId;
      checkDeviceId(deviceId);
      const reason = req.query.reason ?? 'trigger'; // default fails safe: an untagged photo still counts as an alarm
      if (typeof reason !== 'string' || !PHOTO_REASONS.includes(reason)) {
        throw bad(`reason must be one of: ${PHOTO_REASONS.join(', ')}`);
      }
      const body = req.body;
      if (!Buffer.isBuffer(body) || body.length < JPEG_MAGIC.length || !body.subarray(0, 3).equals(JPEG_MAGIC)) {
        throw bad('Body is not a JPEG');
      }

      // Random suffix so the name can't be guessed; the folder is never served statically.
      const filename = `${Date.now()}-${deviceId}-${crypto.randomBytes(6).toString('hex')}.jpg`;
      filePath = path.resolve(config.UPLOAD_DIR, filename);
      await fs.writeFile(filePath, body);

      const photo = await Photo.create({ deviceId, filename, size: body.length, reason });

      // Atomic claim: only an event with no photo yet can be taken, so two photos can't grab the same one.
      // Boot/manual photos never pair, so a reboot test can't steal a real trip's event.
      const event = reason === 'trigger'
        ? await Event.findOneAndUpdate(
            { type: 'tripped', photoId: null, createdAt: { $gte: new Date(Date.now() - ATTACH_WINDOW_MS) } },
            { $set: { photoId: photo._id } },
            { sort: { createdAt: -1 }, returnDocument: 'after' }
          )
        : null;
      if (event) await Photo.updateOne({ _id: photo._id, eventId: null }, { $set: { eventId: event._id } });
      await touchDevice(deviceId);
      res.status(201).json({ photoId: photo._id, eventId: event?._id ?? null });
      // eventId is set if the photo claimed an event that arrived first; the client then attaches it to that event's row.
      safeEmit('photo:new', photoItem(photo, event?._id));
      // After the response: the camera never waits on Drive, and nothing in here can fail the request.
      scheduleAlert(photo._id);
      scheduleRecognition(photo._id);
    } catch (e) {
      if (filePath) await fs.unlink(filePath).catch(() => {}); // no orphan files if the DB write failed
      if (e.type === 'entity.too.large') e.status = 413;
      next(e);
    }
  }
);
