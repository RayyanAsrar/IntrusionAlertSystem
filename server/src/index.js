import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { config } from './config.js';
import { app } from './app.js';
import * as models from './models/index.js';
import { initRealtime } from './realtime.js';
import { startPresenceWatcher } from './services/deviceStatus.js';

fs.mkdirSync(path.resolve(config.UPLOAD_DIR), { recursive: true });

// Connect first, listen second: never accept device traffic we can't store.
await mongoose.connect(config.MONGO_URI, { serverSelectionTimeoutMS: 5000 });
console.log('MongoDB connected');

// Create collections and indexes now, not lazily on first write.
await Promise.all(Object.values(models).map((m) => m.init()));

const server = http.createServer(app); // Socket.IO attaches to the HTTP server, not to Express
initRealtime(server);
startPresenceWatcher();

server.listen(config.PORT, '0.0.0.0', () => {
  console.log(`Listening on 0.0.0.0:${config.PORT}`);
  // The laptop's IP changes with the network (5 GHz home WiFi vs a 2.4 GHz hotspot), so print the current ones.
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) {
        console.log(`  http://${a.address}:${config.PORT}  (${name})`);
      }
    }
  }
});
