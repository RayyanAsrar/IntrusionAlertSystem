import { config } from '../config.js';
import { Device } from '../models/index.js';
import { isOnline } from './presence.js';
import { deviceItem } from './shapes.js';
import { emit } from '../realtime.js';

// Last online/offline we told the dashboard about, per device.
const lastOnline = new Map();

// Called whenever a device talks to us (heartbeat, event, photo): push its fresh status to the dashboard.
export function publishDeviceStatus(deviceId, doc) {
  const item = deviceItem(deviceId, doc);
  lastOnline.set(deviceId, item.online);
  emit('device:status', item);
}

// A dead board sends nothing, so nothing would ever tell the dashboard it went offline.
// This timer notices when a device's last heartbeat becomes older than the offline threshold.
export function startPresenceWatcher(intervalMs = 5000) {
  const tick = async () => {
    try {
      const docs = await Device.find({ deviceId: { $in: config.DEVICE_IDS } }).lean();
      const byId = new Map(docs.map((d) => [d.deviceId, d]));
      for (const id of config.DEVICE_IDS) {
        const doc = byId.get(id);
        const online = isOnline(id, doc?.lastSeen);
        // First look at a device just records its state; only a change is news.
        if (lastOnline.has(id) && lastOnline.get(id) !== online) publishDeviceStatus(id, doc);
        else lastOnline.set(id, online);
      }
    } catch (e) {
      console.error('presence check failed:', e.message);
    }
  };
  tick();
  return setInterval(tick, intervalMs).unref();
}
