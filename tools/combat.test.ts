import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 as V } from 'three'
import { Sword, swordContact, windSlashContact, windSlashHit, windSlashRadius } from '../src/game/combat'
import { IAI_STAGE, TUNE, WIND_SLASH_STAGE } from '../src/core/config'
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
test('a press early in each attack survives until the next combo link', () => {
  const s = new Sword()
  s.tick(TUNE.step, TUNE.step, true, false, { sheathed: true })
  assert.equal(s.stage, IAI_STAGE)
  for (const stage of [0, 1, 2]) {
    s.tick(TUNE.step, TUNE.step, true, false)
    for (let i = 0; i < 120 && s.stage !== stage; i++) tick(s, 1)
    assert.equal(s.stage, stage)
  }
  tick(s, 120)
  assert.equal(s.stage, -1)
  assert.equal(s.seq, 4)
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
test('a held guard outlasts its precise window and lowers on release', () => {
  const s = new Sword()
  s.tick(TUNE.step, TUNE.step, false, true, { holdGuard: true })
  assert.ok(s.guarding)
  assert.equal(s.guardLeft, 0.21)
  for (let i = 0; i < 90; i++)
    s.tick(TUNE.step, TUNE.step, false, false, { holdGuard: true })
  assert.equal(s.guardLeft, 0)
  assert.equal(s.guardPhase, 1)
  assert.ok(s.guarding)
  s.tick(TUNE.step, TUNE.step, false, false)
  assert.equal(s.guarding, false)
})
test('the expanding wind slash hits its forward front within range and height', () => {
  const from = new V(4, 0, 2)
  const facing = Math.PI - 0.34
  const { open, close, range } = TUNE.combat.windSlash
  const release = windSlashRadius(open)
  const contact = new V()
  const hits = (distance: number, bearing: number, y = 0, previous = 0, front: number = range) => {
    const angle = facing + bearing * Math.PI / 180
    const foot = new V(from.x + Math.sin(angle) * distance, y, from.z + Math.cos(angle) * distance)
    return windSlashContact(from, facing, previous, front, foot, 0.38, 1.7, contact)
  }
  assert.ok(release < 1)
  assert.equal(windSlashRadius(close), range)
  assert.ok(hits(0.28, 57, 0, 0, release))
  assert.ok(hits(5.9, 64))
  assert.ok(hits(5.9, -64))
  assert.ok(!hits(5.9, 80))
  assert.ok(!hits(1.6, 180))
  assert.ok(!hits(6.45, 0))
  assert.ok(!hits(3, 0, 3.8))
  assert.ok(!hits(5.6, 0, 0, 2, 3))
  assert.ok(!hits(2, 0, 0, 4, 5))
})
test('wind slash spends the parry opening once and can start during hitstop', () => {
  const s = new Sword()
  s.tick(TUNE.step, TUNE.step, false, false, { windSlash: true })
  assert.equal(s.stage, -1)
  s.parry()
  s.tick(TUNE.step, 0, true, false, { windSlash: true })
  assert.equal(s.stage, WIND_SLASH_STAGE)
  assert.equal(s.time, 0)
  assert.equal(s.counterLeft, 0)
  assert.equal(s.buffer, 0)
  tick(s, 100)
  s.tick(TUNE.step, TUNE.step, false, false, { windSlash: true })
  assert.equal(s.stage, -1)
  assert.equal(s.seq, 1)
})
test('execution uses strict pre-hit thresholds and ignores boss health', () => {
  const maxHp = 100
  for (const [rank, threshold] of [['normal', 20], ['elite', 10]] as const) {
    const below = windSlashHit(threshold - 0.1, maxHp, rank)
    assert.ok(below.execute && below.damage >= threshold - 0.1)
    const at = windSlashHit(threshold, maxHp, rank)
    assert.ok(!at.execute && at.damage === TUNE.combat.windSlash.damageByRank[rank])
    assert.equal(windSlashHit(0, maxHp, rank).execute, false)
  }
  assert.deepEqual(windSlashHit(1, maxHp, 'boss'), { execute: false, damage: 34 })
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
