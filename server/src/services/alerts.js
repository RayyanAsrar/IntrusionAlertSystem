import path from 'node:path';
import { config } from '../config.js';
import { Event, Photo } from '../models/index.js';
import { emailConfigured, sendAlertEmail, describeMailError } from './mailer.js';
import { forwardToDrive, describe } from './driveForward.js';
import { detectedSummary } from './recognizer.js';

// ---- Rate limit ----------------------------------------------------------------------------------------------
// Counted from the photos collection (email.at = when a slot was claimed), so a server restart can't reset it.
// Claims are serialized through one promise chain: two photos finishing together can't both read "no recent email".
let chain = Promise.resolve();
const serialized = (fn) => { const run = chain.then(fn, fn); chain = run.catch(() => {}); return run; };

async function claimSlot(photoId) {
  const now = Date.now();
  const recent = await Photo.findOne({ 'email.at': { $gte: new Date(now - config.ALERT_MIN_GAP_MS) } }).lean();
  if (recent) return false;
  const today = await Photo.countDocuments({ 'email.at': { $gte: new Date(now - 24 * 3600_000) } });
  if (today >= config.ALERT_MAX_PER_DAY) return false;
  await Photo.updateOne({ _id: photoId }, { $set: { 'email.status': 'pending', 'email.at': new Date(now) } });
  return true;
}

const setEmail = (photoId, status, error = null) =>
  Photo.updateOne({ _id: photoId }, { $set: { 'email.status': status, 'email.error': error } });

// ---- Pipeline ------------------------------------------------------------------------------------------------
// 1. is this an alarm?  2. rate limit  3. server email  4. Drive copy, asking Apps Script to email only if step 3
// didn't. Steps run in sequence, which is what prevents two emails for one alarm.
async function handle(photoId) {
  // Re-read now (not at upload time): by this point a late S3 event may have linked itself to the photo.
  const photo = await Photo.findById(photoId);
  if (!photo) return;
  const event = await Event.findOne(photo.eventId ? { _id: photo.eventId } : { photoId: photo._id });
  const sensor = event?.sensor ?? 'unknown';

  // Email rule: a 'trigger' photo only exists because the S3 fired the camera, so it is an alarm even if the
  // S3's event POST was lost. A tripped event linked to the photo also counts.
  const isAlarm = photo.reason === 'trigger' || event?.type === 'tripped';

  let notifyViaAppsScript = false;
  if (!isAlarm) {
    await setEmail(photo._id, 'none');
  } else if (!emailConfigured()) {
    await setEmail(photo._id, 'skipped', 'email not configured');
    notifyViaAppsScript = true; // today's behaviour
  } else if (!(await serialized(() => claimSlot(photo._id)))) {
    await setEmail(photo._id, 'limited', 'rate limit');
    console.warn(`alert email limited: photo ${photo._id}`); // limited on BOTH channels, so the fallback can't flood
  } else {
    try {
      // Whatever recognition has finished by now goes in the email. The alert never waits for it.
      const latest = await Photo.findById(photo._id).select('recognition').lean();
      await sendAlertEmail({
        sensor, at: photo.createdAt,
        detected: latest?.recognition?.status === 'done' ? detectedSummary(latest.recognition.objects) : [],
        photoFile: path.resolve(config.UPLOAD_DIR, photo.filename),
      });
      await setEmail(photo._id, 'sent');
      console.log(`alert email sent: photo ${photo._id}`);
    } catch (e) {
      const msg = describeMailError(e);
      await setEmail(photo._id, 'failed', msg);
      console.error(`alert email failed: photo ${photo._id}: ${msg} (falling back to Apps Script)`);
      notifyViaAppsScript = true;
    }
  }
  await forwardToDrive(photo, { notify: notifyViaAppsScript, sensor });
}

// Fire-and-forget after the response to the camera. Nothing here can throw into a request.
export function scheduleAlert(photoId) {
  const timer = setTimeout(() => {
    handle(photoId).catch((e) => console.error(`alert pipeline crashed: photo ${photoId}: ${describe(e)}`));
  }, config.DRIVE_FORWARD_DELAY_MS);
  timer.unref?.();
}
