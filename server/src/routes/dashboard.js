import path from 'node:path';
import express from 'express';
import mongoose from 'mongoose';
import { config } from '../config.js';
import { Device, Event, Photo } from '../models/index.js';
import { requireUser } from '../middleware/requireUser.js';
import { eventItem, photoItem, deviceItem, CONTROLLABLE } from '../services/shapes.js';
import { isOnline } from '../services/presence.js';
import { publishDeviceStatus } from '../services/deviceStatus.js';

// Read-only routes for the dashboard. Mounted at /api next to the device router, so the guard is per route:
// a router-level requireUser would also block the boards' POSTs.
export const dashboardRouter = express.Router();

const bad = (message, status = 400) => Object.assign(new Error(message), { status });

// Every configured device appears, including ones that have never sent a heartbeat.
dashboardRouter.get('/devices', requireUser, async (req, res, next) => {
  try {
    const docs = await Device.find({ deviceId: { $in: config.DEVICE_IDS } }).lean();
    const byId = new Map(docs.map((d) => [d.deviceId, d]));
    res.set('Cache-Control', 'no-store');
    // serverTime lets the client show "last seen N s ago" without trusting its own clock (a phone can be minutes off).
    res.json({ serverTime: new Date(), devices: config.DEVICE_IDS.map((id) => deviceItem(id, byId.get(id))) });
  } catch (e) {
    next(e);
  }
});

// Events and unpaired photos merged newest first. Paged by a createdAt cursor, not skip/offset, so events that
// arrive live can't shift the next page. (Two items in the exact same millisecond could straddle a page edge; a
// Mongo ObjectId tiebreak would fix that and isn't worth it for one household.)
dashboardRouter.get('/timeline', requireUser, async (req, res, next) => {
  try {
    const limit = Number(req.query.limit ?? 30);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw bad('limit must be an integer from 1 to 100');
    let before = null;
    if (req.query.before !== undefined) {
      before = new Date(String(req.query.before));
      if (Number.isNaN(before.getTime())) throw bad('before must be an ISO date');
    }
    const range = before ? { createdAt: { $lt: before } } : {};

    // Each source returns up to `limit`, so the newest `limit` of the union are always among them.
    const [events, photos] = await Promise.all([
      Event.find(range).sort({ createdAt: -1 }).limit(limit).lean(),
      Photo.find({ ...range, eventId: null }).sort({ createdAt: -1 }).limit(limit).lean(),
    ]);
    const items = [...events.map(eventItem), ...photos.map(photoItem)]
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit);
    res.set('Cache-Control', 'no-store');
    res.json({ items, nextBefore: items.length === limit ? items.at(-1).createdAt : null });
  } catch (e) {
    next(e);
  }
});

// The client sends an id, never a path: the filename comes from the DB, so path traversal is impossible.
dashboardRouter.get('/photos/:id/file', requireUser, async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!/^[0-9a-f]{24}$/i.test(id) || !mongoose.isValidObjectId(id)) throw bad('Invalid photo id', 404);
    const photo = await Photo.findById(id).select('filename').lean();
    if (!photo) throw bad('Photo not found', 404);
    res.set({
      // private: shared caches may not keep it. no-cache: the browser may keep the file but must revalidate with the
      // server first (a cheap 304), and this route checks the login cookie before answering. With max-age instead, a
      // cached photo would still be served after sign-out with no server check at all.
      'Cache-Control': 'private, no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    res.sendFile(photo.filename, { root: path.resolve(config.UPLOAD_DIR) }, (err) => {
      if (err) next(err.code === 'ENOENT' ? bad('Photo file missing', 404) : err);
    });
  } catch (e) {
    next(e);
  }
});

// Arm or disarm the tripwire. The server only records the wish; the S3 picks it up on its next poll (~3 s) and its
// own heartbeat state then confirms it, so the dashboard shows what the board really did, not what was clicked.
// Requiring a JSON content type is a second CSRF barrier: a cross-site form can't send it without a preflight.
dashboardRouter.put('/alarm', requireUser, (req, res, next) => {
  if (!req.is('application/json')) return next(bad('Content-Type must be application/json', 415));
  next();
}, express.json({ limit: '1kb' }), async (req, res, next) => {
  try {
    const { desired, deviceId = 's3' } = req.body && typeof req.body === 'object' ? req.body : {};
    if (desired !== 'armed' && desired !== 'disarmed') throw bad('desired must be "armed" or "disarmed"');
    if (!CONTROLLABLE.includes(deviceId)) throw bad('That device cannot be armed or disarmed');
    const current = await Device.findOne({ deviceId }).lean();
    // Disarm is refused while the board is offline: otherwise a forgotten click would take effect whenever it
    // reconnects. Arm is always allowed (it is the safe direction).
    if (desired === 'disarmed' && !isOnline(deviceId, current?.lastSeen)) throw bad('The board is offline; it cannot be disarmed', 409);
    const device = await Device.findOneAndUpdate({ deviceId }, { $set: { desired } }, { upsert: true, returnDocument: 'after' });
    try { publishDeviceStatus(deviceId, device); } catch (e) { console.error('device:status emit failed:', e.message); }
    res.json(deviceItem(deviceId, device));
  } catch (e) {
    next(e);
  }
});
