import { test } from 'node:test'
import assert from 'node:assert/strict'
import { alarmControl } from './alarmControl.js'

const dev = (o) => ({ controllable: true, online: true, state: 'armed', desired: 'armed', ...o })

test('not controllable (camera): no control', () => assert.equal(alarmControl(dev({ controllable: false })), null))

test('armed and in sync: offers Disarm, no note', () => {
  const c = alarmControl(dev({}))
  assert.deepEqual([c.label, c.action, c.disabled, c.waiting, c.note], ['Disarm', 'disarmed', false, false, null])
})

test('clicked Disarm but the board still reports armed: waiting, button already flipped', () => {
  const c = alarmControl(dev({ desired: 'disarmed', state: 'armed' }))
  assert.equal(c.waiting, true)
  assert.match(c.note, /disarm/)
  assert.equal(c.label, 'Arm')
})

test('disarmed and in sync: offers Arm', () => {
  const c = alarmControl(dev({ desired: 'disarmed', state: 'disarmed' }))
  assert.deepEqual([c.label, c.waiting, c.note], ['Arm', false, null])
})

test('clicked Arm while the board reports disarmed: waiting', () => {
  const c = alarmControl(dev({ desired: 'armed', state: 'disarmed' }))
  assert.equal(c.waiting, true)
  assert.match(c.note, /arm/)
})

test('armed but the beam is not detected: explains what to do, not "waiting"', () => {
  const c = alarmControl(dev({ state: 'not armed' }))
  assert.equal(c.waiting, false)
  assert.match(c.note, /Aim the laser/)
})

test('alarm: the button silences', () => assert.equal(alarmControl(dev({ state: 'alarm' })).label, 'Silence and disarm'))

test('offline: disabled', () => assert.equal(alarmControl(dev({ online: false })).disabled, true))
