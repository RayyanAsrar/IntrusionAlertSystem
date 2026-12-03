// Stands in for the real model worker in tests (RECOGNITION_WORKER). Same message protocol, no download.
// FAKE_RECOGNIZER: 'fail' = every photo errors, 'crash' = the worker dies while loading, anything else = a cat.
import { parentPort } from 'node:worker_threads';

const mode = process.env.FAKE_RECOGNIZER;
if (parentPort) { // `node --test test/` also picks this file up; then there is nothing to do
  if (mode === 'crash') throw new Error('model files are broken');
  parentPort.on('message', ({ id }) => {
    if (mode === 'fail') return parentPort.postMessage({ id, error: 'bad image' });
    parentPort.postMessage({
      id, width: 800, height: 600,
      detections: [
        { label: 'couch', score: 0.4, box: { xmin: 0, ymin: 0, xmax: 1, ymax: 1 } },
        { label: 'cat', score: 0.9, box: { xmin: -0.01, ymin: 0.2, xmax: 1.02, ymax: 0.8 } },
      ],
    });
  });
  parentPort.postMessage({ type: 'ready' });
}
