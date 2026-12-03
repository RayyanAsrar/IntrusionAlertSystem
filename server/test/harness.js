// Starts the real server as a child process against a THROWAWAY database, temp upload folder and free port, with a
// fake SMTP server and fake Apps Script on loopback. The child gets an explicit env and no --env-file, so it can never
// read your .env, your real database, uploads/, Gmail or Drive.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { SMTPServer } from 'smtp-server';
import { hashPassword } from '../src/auth/password.js';
import { simpleParser } from 'mailparser';

const SERVER_DIR = path.resolve(import.meta.dirname, '..');
export const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

export async function startFakeSmtp({ failAuth = false } = {}) {
  const mails = [];
  const server = new SMTPServer({
    allowInsecureAuth: true, disabledCommands: ['STARTTLS'],
    onAuth: (auth, s, cb) => (failAuth ? cb(new Error('Invalid credentials')) : cb(null, { user: 1 })),
    onData(stream, s, cb) {
      simpleParser(stream).then((m) => { mails.push(m); cb(); }, cb);
    },
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { mails, port: server.server.address().port, close: () => new Promise((r) => server.close(r)) };
}

export async function startFakeAppsScript() {
  const calls = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => { calls.push(JSON.parse(body)); res.writeHead(200).end('ok'); });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { calls, url: `http://127.0.0.1:${server.address().port}/exec`, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}

export async function startApp({ env = {}, dbName, uploadDir } = {}) {
  const suffix = crypto.randomBytes(4).toString('hex');
  dbName ??= `intrusion_test_${suffix}`;
  if (!dbName.startsWith('intrusion_test_')) throw new Error('refusing a non-test database name');
  uploadDir ??= fs.mkdtempSync(path.join(os.tmpdir(), 'intrusion-uploads-'));
  const port = await freePort();
  const deviceKey = crypto.randomBytes(16).toString('hex');
  const mongoUri = `mongodb://127.0.0.1:27017/${dbName}`;
  const child = spawn(process.execPath, ['src/index.js'], {
    cwd: SERVER_DIR,
    env: {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
      PORT: String(port), MONGO_URI: mongoUri, DEVICE_KEY: deviceKey, DEVICE_IDS: 's3,cam1',
      UPLOAD_DIR: uploadDir, JWT_SECRET: crypto.randomBytes(24).toString('hex'),
      DRIVE_FORWARD_DELAY_MS: '150',
      RECOGNITION_ENABLED: 'false', // never load (or download) a real model in tests
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error(`server exited early:\n${log}`);
    try { if ((await fetch(`${base}/api/health`)).ok) break; } catch { /* not up yet */ }
    await sleep(100);
  }

  const dev = (p, init = {}) => fetch(base + p, { ...init, headers: { 'x-device-key': deviceKey, ...init.headers } });
  const json = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return {
    base, deviceKey, dbName, mongoUri, uploadDir, get log() { return log; },
    heartbeat: (deviceId = 's3', extra = {}) => dev('/api/heartbeat', json({ deviceId, rssi: -50, state: 'armed', ...extra })),
    event: (type = 'tripped') => dev('/api/events', json({ deviceId: 's3', sensor: 'laser', type })),
    photo: (reason = 'trigger') => dev(`/api/photos?deviceId=cam1&reason=${reason}`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: JPEG }),
    // Creates the admin in the THROWAWAY database and returns a session cookie header for dashboard calls.
    async login(username = 'tester', password = 'test-password-1') {
      const c = await mongoose.createConnection(mongoUri).asPromise();
      await c.collection('users').insertOne({ username, passwordHash: await hashPassword(password) });
      await c.close();
      const res = await fetch(base + '/api/auth/login', json({ username, password }));
      return res.headers.getSetCookie()[0].split(';')[0];
    },
    db: async () => { const c = await mongoose.createConnection(mongoUri).asPromise(); return c; },
    async stop() {
      child.kill();
      await new Promise((r) => (child.exitCode !== null ? r() : child.once('exit', r)));
      const c = await mongoose.createConnection(mongoUri).asPromise();
      if (c.name.startsWith('intrusion_test_')) await c.dropDatabase(); // only ever a throwaway database
      await c.close();
      fs.rmSync(uploadDir, { recursive: true, force: true });
    },
  };
}
