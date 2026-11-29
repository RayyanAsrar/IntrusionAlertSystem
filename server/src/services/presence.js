// The server, not the browser, decides what "online" means. Clients compare against their own clock, which on a phone
// can be minutes off from the laptop's; the server only compares its own timestamps with each other.
// The CAM sends a heartbeat every 30 s, so 75 s tolerates one lost heartbeat plus some slack on flaky WiFi.
// The S3 polls every 3 s (that is how it hears arm/disarm), so 15 s = five missed polls. A longer limit would keep
// showing a dead tripwire as "armed" for over a minute.
export const OFFLINE_AFTER_MS = 75_000;
const PER_DEVICE_MS = { s3: 15_000 };

export const offlineAfter = (deviceId) => PER_DEVICE_MS[deviceId] ?? OFFLINE_AFTER_MS;

export const isOnline = (deviceId, lastSeen, now = Date.now()) =>
  lastSeen != null && now - new Date(lastSeen).getTime() < offlineAfter(deviceId);
