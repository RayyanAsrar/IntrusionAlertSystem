// Mailer against a fake SMTP server on loopback. Needs no database, .env, or network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SMTPServer } from 'smtp-server';

const messages = [];
const smtp = new SMTPServer({
  authOptional: false,
  allowInsecureAuth: true,
  disabledCommands: ['STARTTLS'],
  onAuth: (auth, session, cb) => (auth.password === 'apppass' ? cb(null, { user: 1 }) : cb(new Error('bad creds'))),
  onData(stream, session, cb) {
    const chunks = [];
    stream.on('data', (c) => chunks.push(c));
    stream.on('end', () => { messages.push(Buffer.concat(chunks).toString()); cb(); });
  },
});
await new Promise((r) => smtp.listen(0, '127.0.0.1', r));

Object.assign(process.env, {
  PORT: '5999', MONGO_URI: 'mongodb://127.0.0.1:1/unused', DEVICE_KEY: 'k'.repeat(20), DEVICE_IDS: 's3,cam1',
  UPLOAD_DIR: './unused', JWT_SECRET: 'j'.repeat(40),
  SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.server.address().port),
  SMTP_USER: 'alerts@example.test', SMTP_APP_PASSWORD: 'app pass', DASHBOARD_URL: 'http://dash.example.test:5000/',
});
const { sendAlertEmail } = await import('../src/services/mailer.js');

test('alert email has subject, dashboard link and no password', async () => {
  await sendAlertEmail({ sensor: 'laser', at: new Date() });
  assert.equal(messages.length, 1);
  assert.match(messages[0], /Subject: ALERT: Laser tripwire triggered/);
  assert.match(messages[0], /http:\/\/dash\.example\.test:5000(?!\/)/); // trailing slash trimmed
  assert.ok(!messages[0].includes('apppass'));
});

test.after(() => smtp.close());
