import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './harness.js';

const app = await startApp();
after(() => app.stop());
const cookie = await app.login();

const put = (body, headers = { 'Content-Type': 'application/json', Cookie: cookie }) =>
  fetch(`${app.base}/api/alarm`, { method: 'PUT', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });
const device = async () => (await (await fetch(`${app.base}/api/devices`, { headers: { Cookie: cookie } })).json()).devices.find((d) => d.deviceId === 's3');
const beat = async (extra) => (await app.heartbeat('s3', extra)).json();

test('PUT /api/alarm needs the login cookie; the device key is not enough', async () => {
  assert.equal((await put({ desired: 'disarmed' }, { 'Content-Type': 'application/json' })).status, 401);
  assert.equal((await put({ desired: 'disarmed' }, { 'Content-Type': 'application/json', 'x-device-key': app.deviceKey })).status, 401);
});

test('validation: bad body 400, wrong content type 415, other devices 400', async () => {
  await beat();
  assert.equal((await put({ desired: 'maybe' })).status, 400);
  assert.equal((await put('desired=disarmed', { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie })).status, 415);
  assert.equal((await put({ desired: 'disarmed', deviceId: 'cam1' })).status, 400);
});

test('default is armed, and the heartbeat reply carries desired', async () => {
  assert.equal((await beat()).desired, 'armed');
});

test('disarm -> next heartbeat hears it; the badge shows the board state, desired shows the wish', async () => {
  await beat();
  const res = await put({ desired: 'disarmed' });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).desired, 'disarmed');
  assert.equal((await beat({ state: 'armed' })).desired, 'disarmed');
  const d = await device();
  assert.equal(d.state, 'armed');        // still what the board last reported
  assert.equal(d.desired, 'disarmed');   // what was asked for
  await beat({ state: 'disarmed' });
  assert.equal((await device()).state, 'disarmed');
});

test('reset:true (board rebooted) returns the wish to armed', async () => {
  assert.equal((await beat({ state: 'disarmed' })).desired, 'disarmed');
  const r = await beat({ state: 'armed', reset: true });
  assert.equal(r.desired, 'armed');
  assert.equal((await device()).desired, 'armed');
});

test('reset must be a boolean', async () => {
  assert.equal((await app.heartbeat('s3', { reset: 'yes' })).status, 400);
});

test('disarm is refused (409) while the board is offline; arm is still accepted', async () => {
  const off = await startApp(); // fresh database: the s3 has never sent a heartbeat
  try {
    const c = await off.login();
    const call = (desired) => fetch(`${off.base}/api/alarm`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Cookie: c }, body: JSON.stringify({ desired }) });
    assert.equal((await call('disarmed')).status, 409);
    assert.equal((await call('armed')).status, 200);
  } finally {
    await off.stop();
  }
});

test('online window for the s3 is short (15 s), checked without waiting', async () => {
  const { isOnline } = await import('../src/services/presence.js');
  const now = Date.now();
  assert.equal(isOnline('s3', new Date(now - 10_000), now), true);
  assert.equal(isOnline('s3', new Date(now - 20_000), now), false);
  assert.equal(isOnline('cam1', new Date(now - 60_000), now), true);
});

test('simulated S3 (npm run sim -- s3) follows Disarm and Arm from the dashboard', async () => {
  const { spawn } = await import('node:child_process');
  const sim = spawn(process.execPath, ['../scripts/simulate-device.js', 's3'], {
    cwd: import.meta.dirname + '/..',
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, SERVER_URL: app.base, DEVICE_KEY: app.deviceKey },
  });
  let out = '';
  sim.stdout.on('data', (d) => (out += d));
  sim.stderr.on('data', (d) => (out += d));
  sim.on('exit', (c) => (out += `[exit ${c}]`));
  try {
    const until = async (fn, ms = 9000) => { for (let t = 0; t < ms; t += 100) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)); } assert.fail(`timed out; sim said:\n${out}`); };
    await until(() => out.includes('Simulated S3 running'));
    await new Promise((r) => setTimeout(r, 800)); // let its first reset:true poll land, or the reset would undo our click
    await put({ desired: 'disarmed' });
    await until(async () => (await device()).state === 'disarmed');
    await put({ desired: 'armed' });
    await until(async () => (await device()).state === 'armed');
    assert.match(out, /DISARM/);
  } finally {
    sim.kill();
  }
});
