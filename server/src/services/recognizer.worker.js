// Runs in a worker thread. ONNX inference blocks the JavaScript thread it runs on for the whole 1-2 s; on the main
// thread that would stall heartbeats and camera uploads (measured: up to 6 s). Here it only blocks this worker.
// Protocol: posts {type:'ready'} once the model is loaded; then answers each {id, source} (a file path, or
// the image bytes) with {id, ...result}.
import { parentPort, workerData } from 'node:worker_threads';
import { pipeline, env, RawImage } from '@huggingface/transformers';

const { hubId, cacheDir, minScore, inputSize } = workerData;
env.cacheDir = cacheDir;

const options = { dtype: 'q8' };
let detector;
try {
  // Cache first, network only if the files aren't there: a restart on a hotspot with no internet must still work.
  detector = await pipeline('object-detection', hubId, { ...options, local_files_only: true });
} catch {
  detector = await pipeline('object-detection', hubId, options);
}
// The library's default enlarges our 800x600 photos; shrinking instead made inference 3-5x faster.
(detector.processor.image_processor ?? detector.processor).size = inputSize;

parentPort.on('message', async ({ id, source }) => {
  try {
    const image = await RawImage.read(typeof source === 'string' ? source : new Blob([source]));
    const detections = await detector(image, { threshold: minScore, percentage: true });
    parentPort.postMessage({ id, width: image.width, height: image.height, detections });
  } catch (e) {
    parentPort.postMessage({ id, error: String(e?.message ?? e) });
  }
});
parentPort.postMessage({ type: 'ready' });
