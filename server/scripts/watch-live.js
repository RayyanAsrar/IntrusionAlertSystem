// Print every live Socket.IO message the dashboard would receive. Usage (from server/): npm run watch -- <username>
// Optional: WATCH_URL=http://localhost:5000 (default). The password is typed hidden; the session cookie is never printed.
import { io } from 'socket.io-client';
import { askHidden } from './prompt.js';

const BASE = process.env.WATCH_URL || 'http://localhost:5000';
const username = process.argv[2]?.trim();
if (!username) {
  console.error('Usage: npm run watch -- <username>');
  process.exit(1);
}

const password = await askHidden(`Password for "${username}": `);
const res = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username, password }),
});
if (!res.ok) {
  console.error(`Login failed (${res.status}).`);
  process.exit(1);
}
const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');

const socket = io(BASE, { extraHeaders: { cookie } });
const stamp = () => new Date().toISOString().slice(11, 19);
socket.on('connect', () => console.log(`${stamp()} connected`));
socket.on('disconnect', (why) => console.log(`${stamp()} disconnected (${why})`));
socket.on('connect_error', (e) => console.log(`${stamp()} connect_error: ${e.message}`));
for (const name of ['device:status', 'event:new', 'photo:new']) {
  socket.on(name, (payload) => console.log(`${stamp()} ${name}`, JSON.stringify(payload)));
}
