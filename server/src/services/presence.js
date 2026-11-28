// The server, not the browser, decides what "online" means. Clients compare against their own clock, which on a phone
// can be minutes off from the laptop's; the server only compares its own timestamps with each other.
// Boards send a heartbeat every 30 s, so 75 s tolerates one lost heartbeat plus some slack on flaky CAM WiFi.
export const OFFLINE_AFTER_MS = 75_000;

export const isOnline = (lastSeen, now = Date.now()) =>
  lastSeen != null && now - new Date(lastSeen).getTime() < OFFLINE_AFTER_MS;
