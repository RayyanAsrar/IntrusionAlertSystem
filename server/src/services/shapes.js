import { isOnline } from './presence.js';

// Devices the dashboard may arm/disarm.
export const CONTROLLABLE = ['s3'];

// One shape per kind, used by both the REST timeline/devices and the Socket.IO payloads, so the client merges
// live updates into the same structure it fetched. They carry photo ids, never filenames.
export const eventItem = (e) => ({
  kind: 'event', _id: e._id, deviceId: e.deviceId, sensor: e.sensor, type: e.type,
  photoId: e.photoId ?? null, createdAt: e.createdAt,
});

export const photoItem = (p, eventId = p.eventId) => ({
  kind: 'photo', _id: p._id, deviceId: p.deviceId, reason: p.reason,
  eventId: eventId ?? null, createdAt: p.createdAt,
});

export const deviceItem = (deviceId, d) => ({
  deviceId,
  online: isOnline(deviceId, d?.lastSeen),
  lastSeen: d?.lastSeen ?? null,
  rssi: d?.rssi ?? null,
  state: d?.state ?? null,
  // What the dashboard asked for. `state` (above) is what the board last reported; they differ until it catches up.
  desired: d?.desired ?? 'armed',
  controllable: CONTROLLABLE.includes(deviceId),
});
