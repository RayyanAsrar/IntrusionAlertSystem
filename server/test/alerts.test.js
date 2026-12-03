import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { startApp, startFakeSmtp, startFakeAppsScript, sleep } from './harness.js';

const smtp = await startFakeSmtp();
const script = await startFakeAppsScript();
const baseEnv = {
  SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.port), SMTP_USER: 'alerts@example.test', SMTP_APP_PASSWORD: 'pw',
  ALERT_TO: 'me@example.test', DASHBOARD_URL: 'http://dash.test:5000',
  APPS_SCRIPT_URL: script.url, APPS_SCRIPT_SECRET: 'sekret',
};
const apps = [];
const boot = async (env = {}) => { const a = await startApp({ env: { ...baseEnv, ...env } }); apps.push(a); return a; };
const reset = () => { smtp.mails.length = 0; script.calls.length = 0; };
const waitFor = async (fn, ms = 4000) => { for (let t = 0; t < ms; t += 50) { if (fn()) return; await sleep(50); } throw new Error('timed out waiting'); };
const settle = () => sleep(700); // long enough for a (wrongly) second email to show up

after(async () => { for (const a of apps) await a.stop(); await smtp.close(); await script.close(); });

test('trigger photo then tripped event: one email with the photo, Apps Script told notify=false', async () => {
  reset();
  // The late event must land inside the forward delay; the default 150 ms is too tight on a busy machine.
  const app = await boot({ DRIVE_FORWARD_DELAY_MS: '1500' });
  assert.equal((await app.photo('trigger')).status, 201);
  await sleep(50);
  assert.equal((await app.event('tripped')).status, 201);
  await waitFor(() => script.calls.length === 1);
  await settle();
  assert.equal(smtp.mails.length, 1);
  const m = smtp.mails[0];
  assert.equal(m.to.text, 'me@example.test');
  assert.match(m.subject, /Laser tripwire/);          // sensor name came from the linked event
  assert.match(m.text, /http:\/\/dash\.test:5000/);
  assert.equal(m.attachments.length, 1);
  assert.equal(m.attachments[0].contentType, 'image/jpeg');
  assert.equal(script.calls.length, 1);
  assert.equal(script.calls[0].notify, false);
  assert.ok(script.calls[0].image);
});

test('event first, then photo: still one email', async () => {
  reset();
  const app = await boot();
  await app.event('tripped');
  await app.photo('trigger');
  await waitFor(() => script.calls.length === 1);
  await settle();
  assert.equal(smtp.mails.length, 1);
  assert.equal(script.calls[0].notify, false);
});

test('lost event: a trigger photo alone still sends the email', async () => {
  reset();
  const app = await boot();
  await app.photo('trigger');
  await waitFor(() => script.calls.length === 1);
  assert.equal(smtp.mails.length, 1);
  assert.equal(script.calls[0].notify, false);
});

test('boot and manual photos: no email, Drive copy still happens with notify=false', async () => {
  reset();
  const app = await boot();
  await app.photo('boot');
  await sleep(100);
  await app.photo('manual');
  await waitFor(() => script.calls.length === 2);
  await settle();
  assert.equal(smtp.mails.length, 0);
  assert.deepEqual(script.calls.map((c) => c.notify), [false, false]);
});

test('SMTP rejects the login: falls back to Apps Script email (notify=true), no secret in the log', async () => {
  reset();
  const bad = await startFakeSmtp({ failAuth: true });
  const app = await boot({ SMTP_PORT: String(bad.port), SMTP_APP_PASSWORD: 'super-secret-pw' });
  await app.photo('trigger');
  await waitFor(() => script.calls.length === 1);
  assert.equal(script.calls[0].notify, true);
  assert.equal(bad.mails.length, 0);
  assert.ok(app.log.includes('alert email failed'));
  assert.ok(!app.log.includes('super-secret-pw'));
  await bad.close();
});

test('SMTP not configured: Apps Script keeps sending the email (notify=true)', async () => {
  reset();
  const app = await boot({ SMTP_USER: '', SMTP_APP_PASSWORD: '' });
  await app.photo('trigger');
  await waitFor(() => script.calls.length === 1);
  assert.equal(script.calls[0].notify, true);
  assert.equal(smtp.mails.length, 0);
});

test('rate limit: second alarm inside the gap gets neither email; Drive copy still saved; survives a restart', async () => {
  reset();
  const app = await boot({ ALERT_MIN_GAP_MS: '60000' });
  await app.photo('trigger');
  await waitFor(() => script.calls.length === 1);
  await app.photo('trigger');
  await waitFor(() => script.calls.length === 2);
  assert.equal(smtp.mails.length, 1);
  assert.deepEqual(script.calls.map((c) => c.notify), [false, false]); // limited: no fallback email either

  // Restart on the SAME database: the limit is counted from stored photos, not memory.
  const again = await startApp({ dbName: app.dbName, uploadDir: app.uploadDir, env: { ...baseEnv, ALERT_MIN_GAP_MS: '60000' } });
  apps.push({ stop: async () => {} }); // the first app's stop() drops the DB and folder
  await again.photo('trigger');
  await waitFor(() => script.calls.length === 3);
  await settle();
  assert.equal(smtp.mails.length, 1);
  assert.equal(script.calls[2].notify, false);
  const c = await mongoose.createConnection(again.mongoUri).asPromise();
  const statuses = (await c.collection('photos').find().sort({ createdAt: 1 }).toArray()).map((p) => p.email.status);
  await c.close();
  assert.deepEqual(statuses, ['sent', 'limited', 'limited']);
  await again.stop(); // kills the child; DB cleanup is done by the first app's stop()
});

test('daily cap: the 3rd alarm in a day is limited when the cap is 2', async () => {
  reset();
  const app = await boot({ ALERT_MIN_GAP_MS: '0', ALERT_MAX_PER_DAY: '2' });
  for (let i = 0; i < 3; i++) { await app.photo('trigger'); await sleep(30); }
  await waitFor(() => script.calls.length === 3);
  await settle();
  assert.equal(smtp.mails.length, 2);
});
