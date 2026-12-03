// Analyses every stored photo that has no result yet (taken before this feature) or whose analysis failed.
// Run: npm run recognize-backfill   (an open dashboard needs a reload to show the results)
import mongoose from 'mongoose';
import { config } from '../src/config.js';
import { Photo } from '../src/models/index.js';
import { warmUp, shutdown } from '../src/services/recognizer.js';
import { recognizePhoto, selectedModelId } from '../src/services/recognition.js';

await mongoose.connect(config.MONGO_URI, { serverSelectionTimeoutMS: 5000 });
try {
  const photos = await Photo.find({ 'recognition.status': { $in: [null, 'failed'] } }).sort({ createdAt: -1 }).select('_id').lean();
  console.log(`${photos.length} photo(s) to analyse`);
  if (photos.length) {
    await warmUp(await selectedModelId()); // if the model can't load, stop here instead of failing every photo
    let done = 0;
    for (const { _id } of photos) {
      if ((await recognizePhoto(_id))?.recognition.status === 'done') done++;
    }
    console.log(`Finished: ${done} analysed, ${photos.length - done} failed`);
  }
} catch (e) {
  console.error(`Backfill stopped: ${e.message}`);
  process.exitCode = 1;
} finally {
  await shutdown();
  await mongoose.disconnect();
}
