import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { io } from 'socket.io-client';
import { startApp, sleep } from './harness.js';

const apps = [];
const boot = async (env = {}) => {
  const a = await startApp({ env: { RECOGNITION_ENABLED: 'true', RECOGNITION_WORKER: 'test/fake-recognizer.worker.js', ...env } });
  apps.push(a);
  return a;
};
after(async () => { for (const a of apps) await a.stop(); });

// Polls the throwaway database until the photo's recognition reaches a final state.
async function finished(app, photoId) {
  const db = await app.db();
  try {
    for (let i = 0; i < 80; i++) {
      const p = await db.collection('photos').findOne({ _id: new mongoose.Types.ObjectId(photoId) });
      if (['done', 'failed'].includes(p?.recognition?.status)) return p.recognition;
      await sleep(50);
    }
    throw new Error(`recognition never finished:\n${app.log}`);
  } finally {
    await db.close();
  }
}

test('a photo is analysed after the reply; boxes are clamped, weak labels left out of the summary, dashboard told', async () => {
  const app = await boot();
  const cookie = await app.login();
  const socket = io(app.base, { extraHeaders: { Cookie: cookie }, transports: ['websocket'] });
  const seen = [];
  socket.on('photo:recognized', (m) => seen.push(m));
  await new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('connect_error', reject); });
  try {
    const res = await app.photo('trigger');
    assert.equal(res.status, 201);
    const { photoId } = await res.json();
    const r = await finished(app, photoId);
    assert.equal(r.status, 'done');
    assert.equal(r.model, 'detr-resnet-50');
    assert.deepEqual(r.labels, ['cat']); // couch is below the 0.5 display score
    assert.equal(r.objects.length, 2);   // ...but still stored
    assert.deepEqual(r.objects[0].box, { x: 0, y: 0.2, w: 1, h: 0.6 });
    assert.equal(r.width, 800);
    await sleep(200);
    assert.deepEqual(seen.map((m) => m.recognition.status), ['pending', 'done']);
    assert.equal(seen[1].photoId, photoId);
  } finally {
    socket.close();
  }
});

test('a failing inference marks the photo failed and the upload still succeeds', async () => {
  const app = await boot({ FAKE_RECOGNIZER: 'fail' });
  const res = await app.photo('trigger');
  assert.equal(res.status, 201);
  const r = await finished(app, (await res.json()).photoId);
  assert.equal(r.status, 'failed');
  assert.match(r.error, /bad image/);
});

test('a model that cannot load does not take the server down, and each photo retries', async () => {
  const app = await boot({ FAKE_RECOGNIZER: 'crash' });
  for (let i = 0; i < 2; i++) {
    const res = await app.photo('manual');
    assert.equal(res.status, 201);
    const r = await finished(app, (await res.json()).photoId);
    assert.equal(r.status, 'failed');
    assert.match(r.error, /broken/);
  }
  assert.equal((await app.heartbeat()).status, 200);
});

test('recognition off: photos are stored without a result', async () => {
  const app = await boot({ RECOGNITION_ENABLED: 'false' });
  const { photoId } = await (await app.photo('trigger')).json();
  await sleep(300);
  const db = await app.db();
  const p = await db.collection('photos').findOne({ _id: new mongoose.Types.ObjectId(photoId) });
  await db.close();
  assert.equal(p.recognition?.status ?? null, null);
});
