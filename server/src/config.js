import path from 'node:path';

// Read and validate env vars once at startup, so a typo fails loudly now instead of mid-alarm.
const missing = [];
const need = (name) => {
  const v = process.env[name]?.trim();
  if (!v) missing.push(name);
  return v;
};

const PORT = Number(need('PORT'));
const MONGO_URI = need('MONGO_URI');
const DEVICE_KEY = need('DEVICE_KEY');
const DEVICE_IDS = (need('DEVICE_IDS') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const UPLOAD_DIR = need('UPLOAD_DIR');
const JWT_SECRET = need('JWT_SECRET');

if (missing.length) {
  console.error(`Missing env vars: ${missing.join(', ')}. Copy .env.example to .env and fill it in.`);
  process.exit(1);
}
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  console.error('PORT must be an integer between 1 and 65535.');
  process.exit(1);
}
if (DEVICE_KEY === 'change-me' || DEVICE_KEY.length < 16) {
  console.error('DEVICE_KEY must be changed from the example and be at least 16 characters.');
  process.exit(1);
}

if (JWT_SECRET.length < 32) {
  console.error('JWT_SECRET must be at least 32 characters (see .env.example for a generator command).');
  process.exit(1);
}

// Optional: copy photos to Google Drive (+ email) through the existing Apps Script. Blank = forwarding off.
const APPS_SCRIPT_URL = process.env.APPS_SCRIPT_URL?.trim() || '';
const APPS_SCRIPT_SECRET = process.env.APPS_SCRIPT_SECRET?.trim() || '';
// Wait before forwarding so a late S3 event can still link to the photo (and lend its sensor name).
const DRIVE_FORWARD_DELAY_MS = Number(process.env.DRIVE_FORWARD_DELAY_MS || 5000);

// Optional: server-sent alert email (Gmail + app password). Blank = off; Apps Script keeps sending the email.
const SMTP_USER = process.env.SMTP_USER?.trim() || '';
const SMTP_APP_PASSWORD = (process.env.SMTP_APP_PASSWORD ?? '').replace(/\s+/g, ''); // Google shows it in groups of 4
const ALERT_TO = process.env.ALERT_TO?.trim() || SMTP_USER;
const DASHBOARD_URL = process.env.DASHBOARD_URL?.trim().replace(/\/+$/, '') || '';
const SMTP_HOST = process.env.SMTP_HOST?.trim() || 'smtp.gmail.com'; // overridden only by automated tests
const SMTP_PORT = Number(process.env.SMTP_PORT || 465);
// Rate limit for alert emails (separate from the camera's own 30 s cooldown). 25 s, not 30: upload jitter must not
// make a real second photo look too early.
const ALERT_MIN_GAP_MS = Number(process.env.ALERT_MIN_GAP_MS || 25_000);
const ALERT_MAX_PER_DAY = Number(process.env.ALERT_MAX_PER_DAY || 50);

// Optional: local object detection on photos. On unless set to 'false'.
const RECOGNITION_ENABLED = process.env.RECOGNITION_ENABLED?.trim().toLowerCase() !== 'false';
// Where the downloaded model files live (git-ignored). Relative paths are from server/.
const MODEL_CACHE_DIR = path.resolve(import.meta.dirname, '..', process.env.MODEL_CACHE_DIR?.trim() || 'model-cache');
// Detections below this score are not even stored. The dashboard shows a higher cut-off (0.5) by default.
const RECOGNITION_MIN_SCORE = Number(process.env.RECOGNITION_MIN_SCORE || 0.3);
if (!(RECOGNITION_MIN_SCORE > 0 && RECOGNITION_MIN_SCORE < 1)) {
  console.error('RECOGNITION_MIN_SCORE must be between 0 and 1.');
  process.exit(1);
}
const RECOGNITION_WORKER = process.env.RECOGNITION_WORKER?.trim() || ''; // overridden only by automated tests

export const config = {
  RECOGNITION_ENABLED, MODEL_CACHE_DIR, RECOGNITION_MIN_SCORE, RECOGNITION_WORKER,
  PORT, MONGO_URI, DEVICE_KEY, DEVICE_IDS, UPLOAD_DIR, JWT_SECRET,
  APPS_SCRIPT_URL, APPS_SCRIPT_SECRET, DRIVE_FORWARD_DELAY_MS,
  SMTP_USER, SMTP_APP_PASSWORD, ALERT_TO, DASHBOARD_URL, SMTP_HOST, SMTP_PORT, ALERT_MIN_GAP_MS, ALERT_MAX_PER_DAY,
};
