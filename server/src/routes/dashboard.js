import path from 'node:path';
import express from 'express';
import mongoose from 'mongoose';
import { config } from '../config.js';
import { Device, Event, Photo } from '../models/index.js';
import { requireUser } from '../middleware/requireUser.js';
import { isOnline } from '../services/presence.js';

// Read-only routes for the dashboard. Mounted at /api next to the device router, so the guard is per route:
// a router-level requireUser would also block the boards' POSTs.
export const dashboardRouter = express.Router();

const bad = (message, status = 400) => Object.assign(new Error(message), { status });

// Shapes shared by the REST timeline and the Socket.IO payloads (step 4). They carry photo ids, never filenames.
export const eventItem = (e) => ({
  kind: 'event', _id: e._id, deviceId: e.deviceId, sensor: e.sensor, type: e.type,
  photoId: e.photoId ?? null, createdAt: e.createdAt,
});
export const photoItem = (p) => ({
  kind: 'photo', _id: p._id, deviceId: p.deviceId, reason: p.reason,
  eventId: p.eventId ?? null, createdAt: p.createdAt,
});
export const deviceItem = (deviceId, d) => ({
  deviceId,
  online: isOnline(d?.lastSeen),
  lastSeen: d?.lastSeen ?? null,
  rssi: d?.rssi ?? null,
  state: d?.state ?? null,
});

// Every configured device appears, including ones that have never sent a heartbeat.
dashboardRouter.get('/devices', requireUser, async (req, res, next) => {
  try {
    const docs = await Device.find({ deviceId: { $in: config.DEVICE_IDS } }).lean();
    const byId = new Map(docs.map((d) => [d.deviceId, d]));
    res.set('Cache-Control', 'no-store');
    res.json({ devices: config.DEVICE_IDS.map((id) => deviceItem(id, byId.get(id))) });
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
      'Cache-Control': 'private, max-age=86400', // private: browsers may keep it, shared caches may not
      'X-Content-Type-Options': 'nosniff',
    });
    res.sendFile(photo.filename, { root: path.resolve(config.UPLOAD_DIR) }, (err) => {
      if (err) next(err.code === 'ENOENT' ? bad('Photo file missing', 404) : err);
    });
  } catch (e) {
    next(e);
  }
});
