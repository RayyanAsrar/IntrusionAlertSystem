import os from 'node:os';

// The laptop's IP changes with the network (5 GHz home WiFi vs a 2.4 GHz hotspot), so ask the OS each time.
export function lanUrls(port) {
  const urls = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) {
        urls.push({ name, url: `http://${a.address}:${port}` });
      }
    }
  }
  return urls;
}
