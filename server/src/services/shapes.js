import { isOnline } from './presence.js';

// Devices the dashboard may arm/disarm.
export const CONTROLLABLE = ['s3'];

// One shape per kind, used by both the REST timeline/devices and the Socket.IO payloads, so the client merges
// live updates into the same structure it fetched. They carry photo ids, never filenames.
// `photo` is the event's linked photo, when the caller has it: the event row shows that photo's recognition result.
export const eventItem = (e, photo = null) => ({
  kind: 'event', _id: e._id, deviceId: e.deviceId, sensor: e.sensor, type: e.type,
  photoId: e.photoId ?? null, createdAt: e.createdAt, recognition: photo ? recognitionData(photo) : null,
});

export const photoItem = (p, eventId = p.eventId) => ({
  kind: 'photo', _id: p._id, deviceId: p.deviceId, reason: p.reason,
  eventId: eventId ?? null, createdAt: p.createdAt, recognition: recognitionData(p),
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

// Recognition result of a photo, as sent to the dashboard. null = never analysed.
export const recognitionData = (p) => {
  const r = p.recognition;
  if (!r?.status) return null;
  return {
    status: r.status, labels: [...(r.labels ?? [])],
    objects: (r.objects ?? []).map((o) => ({ label: o.label, score: o.score, box: { x: o.box.x, y: o.box.y, w: o.box.w, h: o.box.h } })),
    width: r.width, height: r.height, model: r.model, ms: r.ms, error: r.error,
  };
};

export const recognitionItem = (p) => ({ photoId: p._id, eventId: p.eventId ?? null, recognition: recognitionData(p) });
