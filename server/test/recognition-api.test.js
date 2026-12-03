import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { startApp, startFakeSmtp, JPEG, sleep } from './harness.js';

const FAKE = { RECOGNITION_ENABLED: 'true', RECOGNITION_WORKER: 'test/fake-recognizer.worker.js' };
const smtp = await startFakeSmtp();
const mailEnv = { SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.port), SMTP_USER: 'a@example.test', SMTP_APP_PASSWORD: 'pw', DRIVE_FORWARD_DELAY_MS: '1500' };
const apps = [];
const boot = async (env = {}) => { const a = await startApp({ env: { ...FAKE, ...env } }); apps.push(a); return a; };
after(async () => { for (const a of apps) await a.stop(); await smtp.close(); });

const waitFor = async (fn, ms = 6000) => { for (let t = 0; t < ms; t += 50) { const v = await fn(); if (v) return v; await sleep(50); } throw new Error('timed out'); };

const app = await boot();
const cookie = await app.login();
const get = async (p) => (await fetch(app.base + p, { headers: { Cookie: cookie } })).json();
const send = (method, p, { type, body, auth = true } = {}) =>
  fetch(app.base + p, { method, headers: { ...(type ? { 'Content-Type': type } : {}), ...(auth ? { Cookie: cookie } : {}) }, body });
const testImage = (body = JPEG, type = 'image/jpeg', auth = true) => send('POST', '/api/recognize/test', { type, body, auth });
const select = (id, auth = true) => send('PUT', '/api/models/selected', { type: 'application/json', body: JSON.stringify({ id }), auth });
const modelReady = (id) => waitFor(async () => (await get('/api/models')).models.find((m) => m.id === id).status === 'ready');

test('the new routes need the login cookie', async () => {
  assert.equal((await testImage(JPEG, 'image/jpeg', false)).status, 401);
  assert.equal((await select('yolos-tiny', false)).status, 401);
  assert.equal((await send('GET', '/api/models', { auth: false })).status, 401);
  assert.equal((await send('POST', '/api/photos/0123456789abcdef01234567/recognize', { auth: false })).status, 401);
});

test('test image: result returned, nothing stored', async () => {
  await modelReady('detr-resnet-50');
  const res = await testImage();
  assert.equal(res.status, 200);
  const r = await res.json();
  assert.deepEqual(r.labels, ['cat']);
  assert.equal(r.model, 'detr-resnet-50');
  assert.equal((await get('/api/timeline')).items.length, 0);
});

test('test image: wrong type 415, mislabelled body 400, too large 413', async () => {
  assert.equal((await testImage('hello', 'text/plain')).status, 415);
  assert.equal((await testImage(JPEG, 'image/png')).status, 400);
  assert.equal((await testImage(Buffer.concat([JPEG, Buffer.alloc(2.5 * 1024 * 1024)]))).status, 413);
});

test('timeline carries the result on unpaired photos and on events, in either pairing order', async () => {
  await app.photo('manual');
  await app.photo('trigger');
  await sleep(300);
  await app.event('tripped'); // claims the earlier trigger photo
  const items = await waitFor(async () => {
    const { items } = await get('/api/timeline');
    return items.length === 2 && items.every((i) => i.recognition?.status === 'done') && items;
  });
  const event = items.find((i) => i.kind === 'event');
  assert.ok(event.photoId);
  assert.deepEqual(event.recognition.labels, ['cat']);
  assert.equal(items.find((i) => i.kind === 'photo').eventId, null);
});

test('re-analyse a stored photo; unknown ids are 404', async () => {
  const { photoId } = await (await app.photo('manual')).json();
  const status = () => get('/api/timeline').then((t) => t.items.find((i) => i._id === photoId)?.recognition);
  await waitFor(async () => (await status())?.status === 'done');
  assert.equal((await send('POST', `/api/photos/${photoId}/recognize`)).status, 202);
  await waitFor(async () => (await status())?.status === 'done');
  assert.equal((await send('POST', '/api/photos/0123456789abcdef01234567/recognize')).status, 404);
  assert.equal((await send('POST', '/api/photos/nonsense/recognize')).status, 404);
});

test('choosing a model: validated, remembered, used for the next image', async () => {
  const list = await get('/api/models');
  assert.equal(list.selected, 'detr-resnet-50');
  assert.deepEqual(list.models.map((m) => m.id), ['detr-resnet-50', 'yolos-tiny']);
  assert.equal((await select('gpt-9')).status, 400);
  assert.equal((await send('PUT', '/api/models/selected', { type: 'text/plain', body: 'yolos-tiny' })).status, 415);
  assert.equal((await select('yolos-tiny')).status, 200);
  await modelReady('yolos-tiny');
  assert.equal((await get('/api/models')).selected, 'yolos-tiny');
  assert.equal((await (await testImage()).json()).model, 'yolos-tiny');
});

test('recognition off: the analysing routes say so', async () => {
  const off = await boot({ RECOGNITION_ENABLED: 'false' });
  const c = await off.login();
  const res = await fetch(`${off.base}/api/recognize/test`, { method: 'POST', headers: { Cookie: c, 'Content-Type': 'image/jpeg' }, body: JPEG });
  assert.equal(res.status, 503);
});

test('alert email names what was recognised', async () => {
  smtp.mails.length = 0;
  const a = await boot(mailEnv);
  await a.photo('trigger');
  await waitFor(() => smtp.mails.length === 1);
  assert.match(smtp.mails[0].subject, /triggered \(cat detected\)$/);
  assert.match(smtp.mails[0].text, /Recognised in it: cat 90%/);
  assert.doesNotMatch(smtp.mails[0].text, /couch/); // below the 0.5 display score
});

test('alert email goes out unchanged when recognition failed', async () => {
  smtp.mails.length = 0;
  const a = await boot({ ...mailEnv, FAKE_RECOGNIZER: 'fail' });
  await a.photo('trigger');
  await waitFor(() => smtp.mails.length === 1);
  assert.match(smtp.mails[0].subject, /triggered$/);
  assert.doesNotMatch(smtp.mails[0].text, /Recognised/);
});

test('backfill analyses photos that have no result', async () => {
  const a = await boot({ RECOGNITION_ENABLED: 'false' });
  await a.photo('manual');
  await a.photo('manual');
  const { stdout } = await promisify(execFile)(process.execPath, ['scripts/recognize-backfill.js'], {
    cwd: path.resolve(import.meta.dirname, '..'),
    env: {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, PORT: '5999', MONGO_URI: a.mongoUri, DEVICE_KEY: a.deviceKey,
      DEVICE_IDS: 's3,cam1', UPLOAD_DIR: a.uploadDir, JWT_SECRET: 'x'.repeat(40), RECOGNITION_WORKER: FAKE.RECOGNITION_WORKER,
    },
    timeout: 30_000,
  });
  assert.match(stdout, /Finished: 2 analysed, 0 failed/);
});
