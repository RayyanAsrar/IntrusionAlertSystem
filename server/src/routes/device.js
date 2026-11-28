import express from 'express';
import { config } from '../config.js';
import { Device, Event } from '../models/index.js';
import { SENSORS, EVENT_TYPES } from '../models/Event.js';
import { deviceAuth } from '../middleware/deviceAuth.js';
import { deviceLimiter } from '../middleware/rateLimit.js';

export const deviceRouter = express.Router();

// Order matters: rate-limit first (cheap), then auth, then parse JSON.
deviceRouter.use(deviceLimiter, deviceAuth);

const bad = (message) => Object.assign(new Error(message), { status: 400 });
const isObj = (b) => b && typeof b === 'object' && !Array.isArray(b);

function checkDeviceId(id) {
  if (typeof id !== 'string' || !config.DEVICE_IDS.includes(id)) {
    throw bad(`deviceId must be one of: ${config.DEVICE_IDS.join(', ')}`);
  }
}

export const touchDevice = (deviceId, fields = {}) =>
  Device.findOneAndUpdate(
    { deviceId },
    { $set: { ...fields, lastSeen: new Date() } },
    { upsert: true, returnDocument: 'after' }
  );

deviceRouter.post('/heartbeat', express.json({ limit: '2kb' }), async (req, res, next) => {
  try {
    const { deviceId, rssi, state } = isObj(req.body) ? req.body : {};
    checkDeviceId(deviceId);
    if (typeof rssi !== 'number' || !Number.isFinite(rssi) || rssi < -120 || rssi > 0) {
      throw bad('rssi must be a number between -120 and 0');
    }
    if (typeof state !== 'string' || state.length === 0 || state.length > 32) {
      throw bad('state must be a non-empty string of at most 32 characters');
    }
    const device = await touchDevice(deviceId, { rssi, state });
    res.json({ ok: true, lastSeen: device.lastSeen });
  } catch (e) {
    next(e);
  }
});

deviceRouter.post('/events', express.json({ limit: '2kb' }), async (req, res, next) => {
  try {
    const { deviceId, sensor, type } = isObj(req.body) ? req.body : {};
    checkDeviceId(deviceId);
    if (!SENSORS.includes(sensor)) throw bad(`sensor must be one of: ${SENSORS.join(', ')}`);
    if (!EVENT_TYPES.includes(type)) throw bad(`type must be one of: ${EVENT_TYPES.join(', ')}`);
    const event = await Event.create({ deviceId, sensor, type });
    await touchDevice(deviceId);
    res.status(201).json(event);
  } catch (e) {
    next(e);
  }
});
