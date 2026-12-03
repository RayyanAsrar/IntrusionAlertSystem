import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyRecognition, fitWithin, percent, seedRecognitions, summarize, visibleObjects } from './recognition.js'

const o = (label, score) => ({ label, score, box: { x: 0, y: 0, w: 1, h: 1 } })
const done = { status: 'done', objects: [o('cat', 0.9)] }
const pending = { status: 'pending', objects: [] }
const ev = (photoId, recognition) => ({ kind: 'event', _id: 'E', photoId, recognition })
const ph = (_id, recognition) => ({ kind: 'photo', _id, recognition })

test('weak detections are hidden; the threshold is adjustable', () => {
  const objects = [o('cat', 0.9), o('couch', 0.4)]
  assert.equal(visibleObjects(objects).length, 1)
  assert.equal(visibleObjects(objects, 0.3).length, 2)
})

test('summary: one entry per label with count and best score, people first', () => {
  const s = summarize([o('laptop', 0.99), o('person', 0.6), o('person', 0.8), o('book', 0.2)])
  assert.deepEqual(s, [{ label: 'person', count: 2, score: 0.8 }, { label: 'laptop', count: 1, score: 0.99 }])
  assert.equal(percent(0.914), '91%')
  assert.equal(percent(0.998), '99%')
  assert.equal(percent(0.29), '29%')
})

test('rows seed results by photo id, for events and unpaired photos', () => {
  const m = seedRecognitions({}, [ev('P1', done), ph('P2', pending), ev(null, null)])
  assert.deepEqual(Object.keys(m), ['P1', 'P2'])
})

test('a stale snapshot never takes a finished result back to pending, but a final one replaces pending', () => {
  assert.equal(seedRecognitions({ P1: done }, [ph('P1', pending)]).P1, done)
  assert.equal(seedRecognitions({ P1: pending }, [ph('P1', done)]).P1, done)
})

test('a live update always wins, including a re-analysis going back to pending', () => {
  assert.equal(applyRecognition({ P1: done }, { photoId: 'P1', recognition: pending }).P1, pending)
})

test('big pictures are scaled down keeping their shape; small ones are left alone', () => {
  assert.deepEqual(fitWithin(4000, 3000, 1600), { width: 1600, height: 1200 })
  assert.deepEqual(fitWithin(800, 600, 1600), { width: 800, height: 600 })
  assert.deepEqual(fitWithin(5000, 1, 1600), { width: 1600, height: 1 })
})
