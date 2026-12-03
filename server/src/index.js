import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import mongoose from 'mongoose';
import { config } from './config.js';
import { app } from './app.js';
import * as models from './models/index.js';
import { initRealtime } from './realtime.js';
import { startPresenceWatcher } from './services/deviceStatus.js';
import { startRecognition } from './services/recognition.js';
import { lanUrls } from './services/lanUrls.js';

fs.mkdirSync(path.resolve(config.UPLOAD_DIR), { recursive: true });

// Connect first, listen second: never accept device traffic we can't store.
await mongoose.connect(config.MONGO_URI, { serverSelectionTimeoutMS: 5000 });
console.log('MongoDB connected');

// Create collections and indexes now, not lazily on first write.
await Promise.all(Object.values(models).map((m) => m.init()));

const server = http.createServer(app); // Socket.IO attaches to the HTTP server, not to Express
initRealtime(server);
startPresenceWatcher();
await startRecognition(); // returns quickly: the model itself loads in the background

server.listen(config.PORT, '0.0.0.0', () => {
  console.log(`Listening on 0.0.0.0:${config.PORT}`);
  // The laptop's IP changes with the network (5 GHz home WiFi vs a 2.4 GHz hotspot), so print the current ones.
  for (const { name, url } of lanUrls(config.PORT)) console.log(`  ${url}  (${name})`);
});
