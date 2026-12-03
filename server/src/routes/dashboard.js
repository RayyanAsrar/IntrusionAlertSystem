import path from 'node:path';
import express from 'express';
import mongoose from 'mongoose';
import { rateLimit } from 'express-rate-limit';
import { config } from '../config.js';
import { Device, Event, Photo, Setting } from '../models/index.js';
import { requireUser } from '../middleware/requireUser.js';
import { eventItem, photoItem, deviceItem, CONTROLLABLE } from '../services/shapes.js';
import { isOnline } from '../services/presence.js';
import { publishDeviceStatus } from '../services/deviceStatus.js';
import { MODELS, findModel, modelStatus, modelError, detect, warmUp } from '../services/recognizer.js';
import { selectedModelId, scheduleRecognition } from '../services/recognition.js';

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
    const linkedIds = events.map((e) => e.photoId).filter(Boolean);
    const linked = await Photo.find({ _id: { $in: linkedIds } }).select('recognition').lean();
    const byPhotoId = new Map(linked.map((p) => [String(p._id), p]));
    // Arrow functions, not .map(photoItem): map's index argument would land in the optional second parameter.
    const items = [...events.map((e) => eventItem(e, byPhotoId.get(String(e.photoId)))), ...photos.map((p) => photoItem(p))]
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

// ---- Object detection ---------------------------------------------------------------------------------------------
function requireRecognition(req, res, next) {
  if (!config.RECOGNITION_ENABLED) return next(bad('Recognition is turned off on the server', 503));
  next();
}

const findPhoto = async (id) => {
  const photo = /^[0-9a-f]{24}$/i.test(id) ? await Photo.findById(id) : null;
  if (!photo) throw bad('Photo not found', 404);
  return photo;
};

// Each test costs seconds of CPU, and shares the queue with real camera photos.
const testLimiter = rateLimit({
  windowMs: 60_000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { error: 'Too many test images; wait a minute' },
});
const IMAGE_MAGIC = { 'image/jpeg': Buffer.from([0xff, 0xd8, 0xff]), 'image/png': Buffer.from([0x89, 0x50, 0x4e, 0x47]) };

// Try the model on any image. Nothing is saved: the bytes go straight to the worker and are then forgotten.
dashboardRouter.post(
  '/recognize/test',
  requireUser, requireRecognition, testLimiter,
  (req, res, next) => {
    if (!req.is(Object.keys(IMAGE_MAGIC))) return next(bad('Content-Type must be image/jpeg or image/png', 415));
    next();
  },
  express.raw({ type: Object.keys(IMAGE_MAGIC), limit: '2mb' }),
  async (req, res, next) => {
    try {
      const magic = IMAGE_MAGIC[req.is(Object.keys(IMAGE_MAGIC))];
      if (!Buffer.isBuffer(req.body) || !req.body.subarray(0, magic.length).equals(magic)) throw bad('Body is not that kind of image');
      const modelId = await selectedModelId();
      // Answer now rather than hold the request open through a first-time download.
      if (modelStatus(modelId) === 'loading') throw bad('The model is still loading; try again shortly', 503);
      let result;
      try {
        result = await detect(modelId, req.body);
      } catch (e) {
        console.error(`recognition test failed: ${e.message}`);
        return res.status(422).json({ error: 'Could not analyse this image (see the server log)' });
      }
      res.set('Cache-Control', 'no-store');
      res.json(result);
    } catch (e) {
      next(e);
    }
  }
);

// (Re-)analyse a stored photo, e.g. one taken before this feature. The result arrives as `photo:recognized`.
dashboardRouter.post('/photos/:id/recognize', requireUser, requireRecognition, async (req, res, next) => {
  try {
    const photo = await findPhoto(req.params.id);
    // Atomic claim: a double click must not queue the same photo twice.
    const claimed = await Photo.updateOne(
      { _id: photo._id, 'recognition.status': { $ne: 'pending' } },
      { $set: { 'recognition.status': 'pending' } }
    );
    if (claimed.modifiedCount) scheduleRecognition(photo._id);
    res.status(202).json({ photoId: photo._id, status: 'pending' });
  } catch (e) {
    next(e);
  }
});

const modelList = async () => ({
  enabled: config.RECOGNITION_ENABLED,
  selected: await selectedModelId(),
  models: MODELS.map(({ id, name, sizeMB, description }) => ({
    id, name, sizeMB, description, status: modelStatus(id), error: modelError(id),
  })),
});

dashboardRouter.get('/models', requireUser, async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json(await modelList());
  } catch (e) {
    next(e);
  }
});

dashboardRouter.put('/models/selected', requireUser, (req, res, next) => {
  if (!req.is('application/json')) return next(bad('Content-Type must be application/json', 415));
  next();
}, express.json({ limit: '1kb' }), async (req, res, next) => {
  try {
    const id = req.body?.id;
    if (typeof id !== 'string' || !findModel(id)) throw bad(`id must be one of: ${MODELS.map((m) => m.id).join(', ')}`);
    await Setting.updateOne({ key: 'recognitionModel' }, { $set: { value: id } }, { upsert: true });
    // Load (and, the first time, download) it now. Queued, so a photo being analysed finishes first.
    if (config.RECOGNITION_ENABLED) warmUp(id).catch((e) => console.error(`recognition: model not available: ${e.message}`));
    res.json(await modelList());
  } catch (e) {
    next(e);
  }
});
