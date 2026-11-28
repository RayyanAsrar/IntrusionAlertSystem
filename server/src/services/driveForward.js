import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import { Event, Photo } from '../models/index.js';

const FORWARD_TIMEOUT_MS = 30_000;

const setDrive = (photoId, status, error = null) =>
  Photo.updateOne({ _id: photoId }, { $set: { 'drive.status': status, 'drive.error': error, 'drive.at': new Date() } });

// Short, secret-free error text for the Photo document and the log.
const describe = (e) => {
  const msg = e?.name === 'TimeoutError' ? 'timeout' : e?.cause?.code ?? e?.message ?? 'unknown error';
  return String(msg).slice(0, 120);
};

async function forward(photoId) {
  if (!config.APPS_SCRIPT_URL || !config.APPS_SCRIPT_SECRET) {
    await setDrive(photoId, 'skipped', 'forwarding not configured');
    return;
  }
  // Re-read now (not at upload time): by this point a late S3 event may have linked itself to the photo.
  const photo = await Photo.findById(photoId);
  if (!photo) return;
  const event = await Event.findOne(photo.eventId ? { _id: photo.eventId } : { photoId: photo._id });

  // Email rule: a 'trigger' photo only exists because the S3 fired the camera, so it is an alarm even if the
  // S3's event POST was lost. A tripped event linked to the photo also counts.
  const notify = photo.reason === 'trigger' || event?.type === 'tripped';
  const sensor = event?.sensor ?? 'unknown';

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
      await setDrive(photoId, 'sent');
      console.log(`drive sent: photo ${photoId} (notify=${notify})`);
    } else {
      throw new Error(`HTTP ${res.status}`);
    }
  } catch (e) {
    const msg = describe(e);
    await setDrive(photoId, 'failed', msg).catch(() => {});
    console.error(`drive failed: photo ${photoId}: ${msg}`);
  }
}

// Fire-and-forget: call after the response to the camera has been sent. Nothing here can throw into a request.
export function scheduleDriveForward(photoId) {
  const timer = setTimeout(() => {
    forward(photoId).catch((e) => console.error(`drive forward crashed: photo ${photoId}: ${describe(e)}`));
  }, config.DRIVE_FORWARD_DELAY_MS);
  timer.unref?.(); // don't hold the process open just for this
}
