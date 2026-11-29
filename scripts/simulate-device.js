// Fake ESP32 devices: lets you test the server (and later the dashboard) without hardware.
// Usage (from server/):  npm run sim -- <command> [args]
//   trip               heartbeat -> tripped event -> 2 s pause -> photo (event arrives first)
//   trip-photo-first   heartbeat -> photo -> 1 s pause -> tripped event (photo arrives first: the likely real order)
//   s3                 behave like the real S3: poll every 3 s, follow Disarm/Arm from the dashboard, Ctrl-C to stop
//   heartbeat [id]     send a heartbeat (default device s3)
//   event <type> [id]  send an event, type = tripped | armed | cleared
//   photo [path] [reason]  upload a JPEG (path "" = built-in tiny one) as cam1; reason = trigger | boot | manual
//                          (default manual, so a plain `photo` never sends the alarm email)
// Env: SERVER_URL (default http://localhost:5000), DEVICE_KEY (read from server/.env via --env-file)
import fs from 'node:fs';

const BASE = process.env.SERVER_URL || 'http://localhost:5000';
const KEY = process.env.DEVICE_KEY;
if (!KEY) {
  console.error('DEVICE_KEY not set. Run through `npm run sim` in server/ so .env is loaded.');
  process.exit(1);
}

// Small real JPEG (64x48, dark grey with the word TEST) so the dashboard has something to render.
const TINY_JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAAwAEADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD5iooortPlAooooAKKKKACiiigAr60/Y5/aO+IkvxC8J+An8Q58Jw213HHp/2K3+VUtppEHmeXv4dQfvdsHivkuvUP2Z/GejfD74z6Hruv3n2DSraK7WW48p5Npe1ljT5UBY5ZlHA7+lD1hJeT++zt8+xrSfLUi721X3XPTvg5+0B49+NP7RPwut/Gevf2zFYatvtl+x28Hlsy4Y/uo1znA65r2bxFJ+2tFrGpvp5xpazytbn/AIknEIY7evzfdx15r4//AGd/FmleBfjb4O1/XLr7DpOn36zXNx5byeWgB52oCx69ga9G174X/AzW9c1HUf8AhoLyftdzJceX/wAIXfNs3sWxncM4z1xUTjZR5f73/ttro6KVSTUuZu+nWz69WT/s3+NTpOhfEC+0jW/Dnh74tSyR3Onav4laGFTBl/tMdtJKPJjmdmUYbAZWPQKSt79ofxN8VrHwxox+LPg1R4rgvYrvSPG8K23yxDcfsrm3QxSDcC4UsGHJwQ1cb8O734U3+geJfAXjC/bS4W1NrvRfH1npPmyqqqybJ4v9b5LqFYRqeGbnHWtLxp4m+Hfw6+C+t+AfBniy/wDiDe+IL+2vbnUptOksLOxSEkgRxSkt5zHhmHBUgZBXBU7Kziv5bfht1jbVvvr/ADDi/ccW/wCa+q633/mv0a207HpvgT9rv4taz8C/il4hvPFnnaxosulLYXP9m2i+SJp3WX5REFbcqgfMDjHGK+VviD8RPEPxT8Tz+IfFGof2nrE6Iklz5McO5VUKo2xqqjAA6Cut8CeM9G0b4F/FLw9eXnk6xrUulNYW3lO3nCGd2l+YAqu1WB+YjOeM15fVOK9o3btb/wABV/xv8zGdWcopOXTXXzYUUUVRzhRRRQAUUUUAFFFFAH//2Q==',
  'base64'
);

async function call(label, path, init) {
  const res = await fetch(BASE + path, { ...init, headers: { 'x-device-key': KEY, ...init.headers } });
  const text = await res.text();
  console.log(`${label.padEnd(10)} ${res.status} ${text}`);
  if (!res.ok) process.exitCode = 1;
  return res.ok ? JSON.parse(text) : null;
}

const json = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const heartbeat = (deviceId = 's3') => call('heartbeat', '/api/heartbeat', json({ deviceId, rssi: -58, state: 'armed' }));

// Same rules as the S3 firmware: report state every 3 s with reset:true until the server answers, follow the reply's
// `desired`, and re-arm by itself after 30 s without any reply while disarmed (the safe default).
async function runS3() {
  let state = 'armed';
  let needReset = true;
  let lastReply = Date.now();
  const post = (path, body) => fetch(BASE + path, { ...json(body), headers: { 'Content-Type': 'application/json', 'x-device-key': KEY } });
  console.log('Simulated S3 running (Ctrl-C to stop). Armed.');
  for (;;) {
    try {
      const res = await post('/api/heartbeat', { deviceId: 's3', rssi: -58, state, ...(needReset ? { reset: true } : {}) });
      const data = res.ok ? await res.json() : null;
      if (data?.desired === 'armed' || data?.desired === 'disarmed') {
        lastReply = Date.now();
        needReset = false;
        if (data.desired !== (state === 'disarmed' ? 'disarmed' : 'armed')) {
          state = data.desired;
          console.log('Dashboard:', state === 'disarmed' ? 'DISARM' : 'ARM');
          await post('/api/events', { deviceId: 's3', sensor: 'laser', type: state }).catch(() => {});
        }
      }
    } catch { /* server down: keep going */ }
    if (state === 'disarmed' && Date.now() - lastReply > 30_000) {
      state = 'armed';
      needReset = true;
      console.log('No server reply for 30 s while disarmed -> re-arming');
    }
    await sleep(3000);
  }
}
const event = (type, deviceId = 's3') => call('event', '/api/events', json({ deviceId, sensor: 'laser', type }));
const photo = (file, reason = 'manual') =>
  call('photo', `/api/photos?deviceId=cam1&reason=${encodeURIComponent(reason)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/jpeg' },
    body: file ? fs.readFileSync(file) : TINY_JPEG,
  });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const [cmd, a, b] = process.argv.slice(2);
try {
  switch (cmd) {
    case 'trip':
      await heartbeat();
      await event('tripped');
      await sleep(2000);
      await photo(undefined, 'trigger');
      break;
    case 'trip-photo-first':
      await heartbeat();
      await photo(undefined, 'trigger');
      await sleep(1000);
      await event('tripped');
      break;
    case 's3': await runS3(); break;
    case 'heartbeat': await heartbeat(a); break;
    case 'event': await event(a, b); break;
    case 'photo': await photo(a, b || undefined); break;
    default:
      console.log('Commands: s3 | trip | trip-photo-first | heartbeat [id] | event <type> [id] | photo [path] [reason]');
      process.exitCode = cmd ? 1 : 0;
  }
} catch (e) {
  console.error(`Request failed: ${e.cause?.code ?? e.message}. Is the server running at ${BASE}?`);
  process.exitCode = 1;
}
