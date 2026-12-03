// Runs recognition for stored photos: in the background, after the camera has its reply. Same style as alerts.js.
import path from 'node:path';
import { config } from '../config.js';
import { Photo, Setting } from '../models/index.js';
import { detect, warmUp, findModel, DEFAULT_MODEL_ID } from './recognizer.js';
import { recognitionItem } from './shapes.js';
import { describe } from './driveForward.js';
import { emit } from '../realtime.js';

export async function selectedModelId() {
  const setting = await Setting.findOne({ key: 'recognitionModel' }).lean();
  return findModel(setting?.value) ? setting.value : DEFAULT_MODEL_ID;
}

// Saves a new recognition state on the photo and tells the dashboard. The emit can never break the pipeline.
async function save(photoId, recognition) {
  const photo = await Photo.findByIdAndUpdate(
    photoId,
    { $set: { recognition: { ...recognition, at: new Date() } } },
    { returnDocument: 'after', runValidators: true }
  );
  if (!photo) return null;
  try { emit('photo:recognized', recognitionItem(photo)); } catch (e) { console.error('photo:recognized emit failed:', e.message); }
  return photo;
}

export async function recognizePhoto(photoId) {
  const photo = await save(photoId, { status: 'pending' });
  if (!photo) return null;
  let modelId = null;
  try {
    modelId = await selectedModelId();
    const result = await detect(modelId, path.resolve(config.UPLOAD_DIR, photo.filename));
    console.log(`recognition: photo ${photoId}: ${result.labels.join(', ') || 'nothing'} (${result.ms} ms)`);
    return await save(photoId, { status: 'done', ...result });
  } catch (e) {
    console.error(`recognition failed: photo ${photoId}: ${describe(e)}`);
    return await save(photoId, { status: 'failed', model: modelId, error: describe(e) });
  }
}

// Fire-and-forget after the response to the camera. Nothing here can throw into a request.
export function scheduleRecognition(photoId) {
  if (!config.RECOGNITION_ENABLED) return;
  recognizePhoto(photoId).catch((e) => console.error(`recognition crashed: photo ${photoId}: ${describe(e)}`));
}

export async function startRecognition() {
  // A restart mid-analysis would leave a photo "pending" for ever.
  await Photo.updateMany(
    { 'recognition.status': 'pending' },
    { $set: { 'recognition.status': 'failed', 'recognition.error': 'server restarted' } }
  );
  if (!config.RECOGNITION_ENABLED) return console.log('recognition: off (RECOGNITION_ENABLED=false)');
  const modelId = await selectedModelId();
  console.log(`recognition: loading ${findModel(modelId).name} in the background`);
  warmUp(modelId).catch((e) => console.error(`recognition: model not available: ${describe(e)}`));
}
