// Owns the model: which ones exist, the worker thread that runs the current one, and a one-at-a-time queue.
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { performance } from 'node:perf_hooks';
import { config } from '../config.js';

// To add a model: one entry here (it must be an ONNX object-detection model on the Hugging Face hub).
export const MODELS = [
  {
    id: 'detr-resnet-50',
    hubId: 'Xenova/detr-resnet-50',
    name: 'DETR ResNet-50',
    sizeMB: 43,
    description: 'More accurate. About 1.5 s per photo on this laptop.',
  },
  {
    id: 'yolos-tiny',
    hubId: 'Xenova/yolos-tiny',
    name: 'YOLOS tiny',
    sizeMB: 10,
    description: 'Smaller and slightly faster (about 1.2 s), but more duplicate and wrong detections.',
  },
];
export const DEFAULT_MODEL_ID = MODELS[0].id;
export const findModel = (id) => MODELS.find((m) => m.id === id) ?? null;
export const modelError = (id) => errors.get(id) ?? null;

const INPUT_SIZE = { shortest_edge: 480, longest_edge: 800 };
const LOAD_TIMEOUT_MS = 5 * 60_000; // the first load includes the download
const RUN_TIMEOUT_MS = 120_000;
const MAX_OBJECTS = 30;
export const SHOW_SCORE = 0.5;

let current = null; // { modelId, worker, ready: Promise, pending: Map }
const errors = new Map(); // modelId -> last load error

export function modelStatus(id) {
  if (current?.modelId === id) return current.loaded ? 'ready' : 'loading';
  if (errors.has(id)) return 'error';
  const file = path.join(config.MODEL_CACHE_DIR, ...findModel(id).hubId.split('/'), 'onnx', 'model_quantized.onnx');
  return fs.existsSync(file) ? 'downloaded' : 'not-downloaded';
}

function stopWorker(state, reason) {
  if (current === state) current = null;
  for (const job of state.pending.values()) job.reject(new Error(reason));
  state.pending.clear();
  state.worker.terminate().catch(() => {});
}

function withTimeout(promise, ms, message) {
  let timer;
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// One worker per model. Switching models ends the old thread, which is the sure way to give its memory back.
// A worker that died (or never loaded) is forgotten, so the next photo simply tries again.
async function ensureWorker(modelId) {
  if (current && current.modelId !== modelId) stopWorker(current, 'model changed');
  if (!current) {
    const model = findModel(modelId);
    const script = config.RECOGNITION_WORKER
      ? path.resolve(config.RECOGNITION_WORKER)
      : new URL('./recognizer.worker.js', import.meta.url);
    const worker = new Worker(script, {
      workerData: { hubId: model.hubId, cacheDir: config.MODEL_CACHE_DIR, minScore: config.RECOGNITION_MIN_SCORE, inputSize: INPUT_SIZE },
    });
    const state = { modelId, worker, loaded: false, pending: new Map() };
    const started = performance.now();
    errors.delete(modelId);
    state.ready = new Promise((resolve, reject) => {
      const die = (message) => {
        if (!state.loaded) errors.set(modelId, message);
        reject(new Error(message));
        stopWorker(state, message);
      };
      worker.on('message', (msg) => {
        if (msg.type === 'ready') {
          state.loaded = true;
          console.log(`recognition: ${model.name} ready (${((performance.now() - started) / 1000).toFixed(1)}s)`);
          return resolve();
        }
        state.pending.get(msg.id)?.resolve(msg);
        state.pending.delete(msg.id);
      });
      worker.on('error', (e) => die(e.message));
      worker.on('exit', (code) => die(`recognition worker stopped (code ${code})`));
    });
    state.ready.catch(() => {}); // each caller awaits it too; this only avoids an "unhandled rejection"
    current = state;
  }
  const state = current;
  try {
    await withTimeout(state.ready, LOAD_TIMEOUT_MS, 'model load timed out');
  } catch (e) {
    errors.set(modelId, e.message);
    stopWorker(state, e.message);
    throw e;
  }
  return state;
}

// A queue of one: a burst of photos waits its turn instead of fighting over the CPU and RAM.
let chain = Promise.resolve();
const serialized = (fn) => { const run = chain.then(fn, fn); chain = run.catch(() => {}); return run; };

const clamp = (v) => Math.min(1, Math.max(0, v));
const round = (v) => Math.round(v * 10_000) / 10_000;

// Model output (corner points, sometimes a little outside the image) -> what we store: x, y, w, h inside 0..1.
export function normalize(detections) {
  return detections
    .map(({ label, score, box }) => {
      const x = clamp(box.xmin);
      const y = clamp(box.ymin);
      return { label, score: round(score), box: { x: round(x), y: round(y), w: round(clamp(box.xmax) - x), h: round(clamp(box.ymax) - y) } };
    })
    .filter((o) => o.box.w > 0 && o.box.h > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_OBJECTS);
}

export const summaryLabels = (objects, minScore = SHOW_SCORE) =>
  [...new Set(objects.filter((o) => o.score >= minScore).map((o) => o.label))];

// Best score per label worth reporting, people first: [{ label: 'person', score: 0.91 }, ...]
export function detectedSummary(objects, minScore = SHOW_SCORE) {
  const best = new Map();
  for (const { label, score } of objects) {
    if (score >= minScore && score > (best.get(label) ?? 0)) best.set(label, score);
  }
  return [...best]
    .map(([label, score]) => ({ label, score }))
    .sort((a, b) => (b.label === 'person') - (a.label === 'person') || b.score - a.score);
}

let nextId = 0;

async function run(modelId, source) {
  const state = await ensureWorker(modelId);
  const id = ++nextId;
  const started = performance.now();
  const reply = new Promise((resolve, reject) => {
    state.pending.set(id, { resolve, reject });
    state.worker.postMessage({ id, source });
  });
  let msg;
  try {
    msg = await withTimeout(reply, RUN_TIMEOUT_MS, 'recognition timed out');
  } catch (e) {
    stopWorker(state, e.message); // a stuck worker can't be trusted with the next photo
    throw e;
  }
  if (msg.error) throw new Error(msg.error);
  const objects = normalize(msg.detections);
  return { objects, labels: summaryLabels(objects), width: msg.width, height: msg.height, model: modelId, ms: Math.round(performance.now() - started) };
}

// Analyses an image (file path, or the bytes of a JPEG/PNG) with the given model.
export const detect = (modelId, source) => serialized(() => run(modelId, source));

// Ends the worker thread (scripts need this to exit; the server just keeps it).
export const shutdown = () => serialized(() => { if (current) stopWorker(current, 'shutting down'); });

// Loads the model ahead of the first photo.
export const warmUp = (modelId) => serialized(() => ensureWorker(modelId));
