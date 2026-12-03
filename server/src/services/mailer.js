import fs from 'node:fs/promises';
import nodemailer from 'nodemailer';
import { config } from '../config.js';
import { lanUrls } from './lanUrls.js';

export const emailConfigured = () => !!(config.SMTP_USER && config.SMTP_APP_PASSWORD);

let transport = null;
function getTransport() {
  // Port 465 = TLS from the first byte (Gmail). Anything else must upgrade with STARTTLS, except loopback,
  // which only the automated tests use (a fake SMTP server on this machine).
  const loopback = ['127.0.0.1', 'localhost', '::1'].includes(config.SMTP_HOST);
  transport ??= nodemailer.createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_PORT === 465,
    requireTLS: !loopback && config.SMTP_PORT !== 465,
    ignoreTLS: loopback,
    auth: { user: config.SMTP_USER, pass: config.SMTP_APP_PASSWORD },
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
  });
  return transport;
}

// DASHBOARD_URL if set, else the laptop's current LAN address(es): the IP changes with the network.
function dashboardLinks() {
  if (config.DASHBOARD_URL) return [config.DASHBOARD_URL];
  return lanUrls(config.PORT).map((u) => u.url);
}

const SENSOR_NAMES = { laser: 'Laser tripwire', reed: 'Door', pir: 'Motion', flame: 'Flame' };

// Plain text only plus the JPEG attached: nothing in the body comes from a device except the sensor name,
// which the server validated against a fixed list.
export async function sendAlertEmail({ sensor, at, photoFile, detected = [] } = {}) {
  if (!emailConfigured()) throw new Error('email not configured');
  const name = SENSOR_NAMES[sensor] ?? 'Intrusion sensor';
  const links = dashboardLinks();
  const lines = [
    `${name} triggered at ${at.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'medium' })}.`,
    '',
    photoFile ? 'The photo is attached.' : 'No photo is attached.',
    // Labels come from the model's fixed list of 80 object types.
    ...(detected.length
      ? [`Recognised in it: ${detected.map((d) => `${d.label} ${Math.floor(d.score * 100 + 1e-6)}%`).join(', ')} (automatic, can be wrong).`]
      : []),
    '',
    links.length ? `Dashboard (same WiFi only): ${links.join('  or  ')}` : 'Dashboard: open it on the laptop.',
  ];
  await getTransport().sendMail({
    from: config.SMTP_USER,
    to: config.ALERT_TO,
    subject: `ALERT: ${name} triggered${detected.length ? ` (${detected.slice(0, 3).map((d) => d.label).join(', ')} detected)` : ''}`,
    text: lines.join('\n'),
    attachments: photoFile ? [{ filename: 'intruder.jpg', content: await fs.readFile(photoFile), contentType: 'image/jpeg' }] : [],
  });
}

// Short, secret-free text for logs and the Photo document.
export const describeMailError = (e) => String(e?.code ?? e?.responseCode ?? e?.message ?? 'unknown error').slice(0, 80);
