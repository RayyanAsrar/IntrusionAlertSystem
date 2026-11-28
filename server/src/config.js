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
const DRIVE_FORWARD_DELAY_MS = 5000;

export const config = {
  PORT, MONGO_URI, DEVICE_KEY, DEVICE_IDS, UPLOAD_DIR, JWT_SECRET,
  APPS_SCRIPT_URL, APPS_SCRIPT_SECRET, DRIVE_FORWARD_DELAY_MS,
};
