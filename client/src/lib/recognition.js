// Pure helpers for object-detection results (no React, so they run under `node --test`).
export const SHOW_SCORE = 0.5 // same cut-off the server uses for labels and the email

// Rounded down, so 0.998 never reads as a certain "100%". (The tiny addition absorbs float error: 0.29 * 100 < 29.)
export const percent = (score) => `${Math.floor(score * 100 + 1e-6)}%`

export const visibleObjects = (objects = [], minScore = SHOW_SCORE) => objects.filter((o) => o.score >= minScore)

// Scales a size down (never up) so its longer side is at most `max`.
export function fitWithin(width, height, max) {
  const scale = Math.min(1, max / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

// One entry per label with its count and best score; people first, since that's what matters here.
export function summarize(objects, minScore = SHOW_SCORE) {
  const byLabel = new Map()
  for (const { label, score } of visibleObjects(objects, minScore)) {
    const s = byLabel.get(label) ?? { label, count: 0, score: 0 }
    byLabel.set(label, { label, count: s.count + 1, score: Math.max(s.score, score) })
  }
  return [...byLabel.values()].sort((a, b) => (b.label === 'person') - (a.label === 'person') || b.score - a.score)
}

export const photoIdOf = (item) => (item.kind === 'event' ? item.photoId : item._id)

// Results are kept by photo id, apart from the timeline rows: an update can arrive before the row that shows it.
const isFinal = (r) => r?.status === 'done' || r?.status === 'failed'

// From a page or a new row: a snapshot that may be older than what we already heard live, so it never takes a finished
// result back to "pending".
export function seedRecognitions(map, items) {
  let next = map
  for (const item of items) {
    const id = photoIdOf(item)
    if (!id || !item.recognition || (isFinal(next[id]) && !isFinal(item.recognition))) continue
    next = { ...next, [id]: item.recognition }
  }
  return next
}

// A live photo:recognized message is always the latest word (a re-analysis really does go back to "pending").
export const applyRecognition = (map, { photoId, recognition }) => (recognition ? { ...map, [photoId]: recognition } : map)
