import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import { Photo } from '../models/index.js';

const FORWARD_TIMEOUT_MS = 30_000;

const setDrive = (photoId, status, error = null) =>
  Photo.updateOne({ _id: photoId }, { $set: { 'drive.status': status, 'drive.error': error, 'drive.at': new Date() } });

// Short, secret-free error text for the Photo document and the log.
export const describe = (e) => {
  const msg = e?.name === 'TimeoutError' ? 'timeout' : e?.cause?.code ?? e?.message ?? 'unknown error';
  return String(msg).slice(0, 120);
};

// Copies the photo to Drive through the Apps Script. `notify` tells the script whether to ALSO email: the alert
// pipeline (alerts.js) sets it true only when the server's own email didn't go out, so one alarm = one email.
export async function forwardToDrive(photo, { notify, sensor }) {
  if (!config.APPS_SCRIPT_URL || !config.APPS_SCRIPT_SECRET) {
    await setDrive(photo._id, 'skipped', 'forwarding not configured');
    return;
  }
  try {
    const image = (await fs.readFile(path.resolve(config.UPLOAD_DIR, photo.filename))).toString('base64');
    const res = await fetch(config.APPS_SCRIPT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: config.APPS_SCRIPT_SECRET, sensor, notify, image }),
      // Apps Script runs the code, then answers with a redirect. Don't follow it; 200 or 302 means it ran.
      redirect: 'manual',
      signal: AbortSignal.timeout(FORWARD_TIMEOUT_MS),
    });
    if (res.status === 200 || res.status === 302) {
      await setDrive(photo._id, 'sent');
      console.log(`drive sent: photo ${photo._id} (apps-script email=${notify})`);
    } else {
      throw new Error(`HTTP ${res.status}`);
    }
  } catch (e) {
    const msg = describe(e);
    await setDrive(photo._id, 'failed', msg).catch(() => {});
    console.error(`drive failed: photo ${photo._id}: ${msg}`);
  }
}
