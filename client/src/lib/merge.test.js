// Run with: npm test (from client/). Node's built-in test runner, no extra packages.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addEvent, addPhoto, itemKey, mergePage } from './merge.js'

const t = (s) => new Date(Date.UTC(2026, 10, 28, 12, 0, s)).toISOString()
const ev = (id, s, photoId = null) => ({ kind: 'event', _id: id, deviceId: 's3', sensor: 'laser', type: 'tripped', photoId, createdAt: t(s) })
const ph = (id, s, eventId = null) => ({ kind: 'photo', _id: id, deviceId: 'cam1', reason: 'trigger', eventId, createdAt: t(s) })
const ids = (l) => l.map((i) => i._id).join(',')

test('event first, then photo:new(eventId) attaches the thumbnail, no extra row', () => {
  let l = addEvent([], ev('E1', 1), { fresh: true })
  assert.equal(l[0].photoId, null)
  l = addPhoto(l, ph('P1', 2, 'E1'))
  assert.equal(ids(l), 'E1')
  assert.equal(l[0].photoId, 'P1')
  assert.equal(l[0].fresh, true)
})

test('photo first (own row), then event:new(photoId) removes the photo row', () => {
  let l = addPhoto([], ph('P1', 1))
  assert.equal(ids(l), 'P1')
  l = addEvent(l, ev('E1', 2, 'P1'), { fresh: true })
  assert.equal(ids(l), 'E1')
  assert.equal(l[0].photoId, 'P1')
})

test('crossed messages: photo:new(E1) before E1 exists, then event:new with the remembered link', () => {
  let l = addPhoto([], ph('P1', 2, 'E1')) // event unknown: nothing added, no stray photo row
  assert.equal(l.length, 0)
  l = addEvent(l, ev('E1', 1, null), { link: 'P1' })
  assert.equal(l[0].photoId, 'P1')
})

test('a stale event:new (photoId null) never erases an attached photoId', () => {
  let l = addPhoto(addEvent([], ev('E1', 1)), ph('P1', 2, 'E1'))
  l = addEvent(l, ev('E1', 1, null))
  assert.equal(l[0].photoId, 'P1')
})

test('duplicate messages collapse', () => {
  assert.equal(addEvent(addEvent([], ev('E1', 1)), ev('E1', 1)).length, 1)
  assert.equal(addPhoto(addPhoto([], ph('P9', 5)), ph('P9', 5)).length, 1)
})

test('newest first regardless of arrival order', () => {
  const l = addEvent(addEvent(addEvent([], ev('A', 1)), ev('C', 3)), ev('B', 2))
  assert.equal(ids(l), 'C,B,A')
})

test('reconnect refetch: the page wins for its rows, older loaded pages survive', () => {
  const cur = [ev('E3', 3), ph('P2', 2), ev('E0', 0)] // P2 was unpaired locally; E0 came from "page 2"
  const page = [ev('E3', 3, 'PX'), ev('E2', 2, 'P2'), ev('E4', 4)] // while disconnected: E2 took P2, E4 happened
  const l = mergePage(cur, page)
  assert.equal(ids(l), 'E4,E3,E2,E0')
  assert.equal(l.find((r) => r._id === 'E2').photoId, 'P2')
  assert.equal(l.find((r) => r._id === 'E3').photoId, 'PX')
})

test('itemKey distinguishes kinds with the same id', () => {
  assert.notEqual(itemKey(ev('X', 1)), itemKey(ph('X', 1)))
})
