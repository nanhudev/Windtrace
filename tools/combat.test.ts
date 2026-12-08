import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 as V } from 'three'
import { Sword, swordContact, windSlashHit } from '../src/game/combat'
import { TUNE, WIND_SLASH_STAGE } from '../src/core/config'
const tick = (s: Sword, n: number) => {
  for (let i = 0; i < n; i++) s.tick(TUNE.step, TUNE.step, false, false)
}
test('sweep catches a target between successive blade poses and misses above it', () => {
  const f = new V(0, 0, 1),
    a = new V(-1, 1, 0),
    b = new V(-1, 1, 2),
    c = new V(1, 1, 0),
    d = new V(1, 1, 2)
  assert.ok(swordContact(a, b, c, d, f, 0.3, 1.8))
  f.y = 3
  assert.ok(!swordContact(a, b, c, d, f, 0.3, 1.8))
})
test('guard has a 210 ms window and cannot be refreshed by mashing', () => {
  const s = new Sword()
  s.tick(0, 0, false, true)
  assert.equal(s.guardLeft, 0.21)
  tick(s, 25)
  assert.ok(s.guardLeft > 0)
  tick(s, 1)
  assert.equal(s.guardLeft, 0)
  s.tick(0, 0, false, true)
  assert.equal(s.guardLeft, 0)
  tick(s, 61)
  s.tick(0, 0, false, true)
  assert.equal(s.guardLeft, 0.21)
})
test('counter consumes its opening, even during a frozen actor frame', () => {
  const s = new Sword()
  s.parry()
  s.tick(0.008, 0, true, false)
  assert.equal(s.stage, 3)
  assert.equal(s.counterLeft, 0)
})
test('wind slash spends the parry opening once and can start during hitstop', () => {
  const s = new Sword()
  s.tick(TUNE.step, TUNE.step, false, false, true)
  assert.equal(s.stage, -1)
  s.parry()
  s.tick(TUNE.step, 0, true, false, true)
  assert.equal(s.stage, WIND_SLASH_STAGE)
  assert.equal(s.time, 0)
  assert.equal(s.counterLeft, 0)
  assert.equal(s.buffer, 0)
  tick(s, 100)
  s.tick(TUNE.step, TUNE.step, false, false, true)
  assert.equal(s.stage, -1)
  assert.equal(s.seq, 1)
})
test('execution uses strict pre-hit thresholds and ignores boss health', () => {
  const maxHp = 100
  for (const [rank, threshold] of [['normal', 20], ['elite', 10]] as const) {
    const below = windSlashHit(threshold - 0.1, maxHp, rank)
    assert.ok(below.execute && below.damage >= threshold - 0.1)
    const at = windSlashHit(threshold, maxHp, rank)
    assert.ok(!at.execute && at.damage < threshold)
    assert.equal(windSlashHit(0, maxHp, rank).execute, false)
  }
  assert.equal(windSlashHit(1, maxHp, 'boss').execute, false)
})
test('same attack retains per-target hit history, chaining clears it', () => {
  const s = new Sword()
  s.tick(0.008, 0.008, true, false)
  s.seen.add(7)
  tick(s, 19)
  s.tick(0.008, 0.008, true, false)
  tick(s, 7)
  assert.equal(s.stage, 1)
  assert.equal(s.seen.size, 0)
})
