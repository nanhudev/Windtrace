import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 as V } from 'three'
import { Sword, bladeClashPoint, swordContact } from '../src/game/combat'
import { CHARGED_STAGE, IAI_STAGE, TUNE } from '../src/core/config'
import { ContactFeedback, impactProfiles } from '../src/game/impact'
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
test('clash glints resolve the same instant on both moving blades', () => {
  const blade = (x: number, z: number) => new V(x, 1, z)
  const defender = { prevBase: blade(-1, 0), prevTip: blade(1, 0), base: blade(-.9, 0), tip: blade(1.1, 0) }
  const threat = {
    prevBase: new V(-.2, .5, -.26), prevTip: new V(-.2, 1.5, -.26),
    base: new V(.8, .5, .74), tip: new V(.8, 1.5, .74),
  }
  const hit = new V(0, 0, .5)
  const at = bladeClashPoint(hit, defender, hit, threat)
  assert.equal(at, hit)
  assert.ok(at.distanceTo(blade(.06, 0)) < .006, JSON.stringify(at))
  assert.deepEqual(threat.base.toArray(), [.8, .5, .74])
})

test('a visible bind on the frozen pose wins over an older crossing', () => {
  const base = new V(-1, 1, 0), tip = new V(1, 1, 0)
  const defender = { base, tip, prevBase: base, prevTip: tip }
  const threat = {
    prevBase: new V(-.6, .4, 0), prevTip: new V(-.6, 1.5, 0),
    base: new V(.7, .4, .01), tip: new V(.7, 1.5, .01),
  }
  const p = bladeClashPoint(new V(), defender, base, threat)
  assert.ok(p.distanceTo(new V(.7, 1, .005)) < 1e-6)
})

test('radial and separated weapon contacts stay on the defending edge, including a collapsed pose', () => {
  const base = new V(0, 1, 0), tip = new V(0, 1, 2)
  const defender = { base, tip, prevBase: base, prevTip: tip }
  const hit = new V(.8, .5, 1.1), expected = new V(0, 1, 1.1)
  const output = new V()
  assert.ok(bladeClashPoint(output, defender, hit).equals(expected))
  const other = { ...defender, base: new V(2, 1, 0), prevBase: new V(2, 1, 0), tip: new V(2, 1, 2), prevTip: new V(2, 1, 2) }
  assert.ok(bladeClashPoint(output, defender, hit, other).equals(expected))
  assert.ok(bladeClashPoint(output, { ...defender, tip: base, prevTip: base }, hit).equals(base))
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
test('a cue can queue guard before its 210 ms active span', () => {
  const s = new Sword()
  s.tick(0, 0, false, true, { guardDelay: 0.06 })
  assert.equal(s.guardLeft, 0)
  s.tick(0.06, 0.06, false, false)
  assert.equal(s.guardLeft, 0.21)
  s.tick(0.21, 0.21, false, false)
  assert.equal(s.guardLeft, 0)
})
test('confirmed iai flows into the regular sequence and the 280 ms grace resumes a finished cut', () => {
  const s = new Sword()
  s.tick(0, 0, true, false, { sheathed: true })
  assert.equal(s.stage, IAI_STAGE)
  s.tick(0.1, 0.135, true, false)
  assert.equal(s.buffer, TUNE.combat.inputBuffer)
  s.seen.add(1)
  s.tick(0.05, 0.075, false, false)
  assert.equal(s.stage, 0)
  s.tick(0.34, 0.34, false, false)
  assert.equal(s.comboGrace, TUNE.combat.comboGrace)
  s.tick(0.27, 0.27, true, false)
  assert.equal(s.stage, 1)
  s.tick(0.1, 0.17, true, false)
  s.tick(0.06, 0.06, false, false)
  assert.equal(s.stage, 2)
})
test('wind step can cancel a cut and the latter half of hurt stun', () => {
  const s = new Sword()
  for (const stage of [IAI_STAGE, 0, 1, 2]) {
    s.cut(stage)
    s.time = 0.44 * s.spec.duration
    assert.equal(s.canStep, false)
    s.time = 0.55 * s.spec.duration
    assert.equal(s.canStep, true)
    s.windStep()
    assert.equal(s.stage, -1)
  }
  s.hit()
  assert.equal(s.canStep, false)
  s.tick(0.08, 0, false, false)
  assert.equal(s.canStep, true)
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
test('holding primary strikes immediately and follows with one charged swing', () => {
  const sword = new Sword()
  sword.tick(TUNE.step, TUNE.step, true, false, { primaryHeld: true })
  assert.equal(sword.stage, 0)
  const stages: number[] = []
  for (let i = 0; i < 160; i++) {
    sword.tick(TUNE.step, TUNE.step, false, false, { primaryHeld: true })
    if (sword.started) stages.push(sword.stage)
  }
  assert.deepEqual(stages, [CHARGED_STAGE])
  assert.equal(sword.stage, -1)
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

test('a confirmed cut opens cancels before a whiff and preserves the complete miss sweep', () => {
  const s = new Sword()
  s.cut(IAI_STAGE)
  s.time = s.spec.duration * .47
  assert.equal(s.canDefend, false)
  assert.equal(s.canFinish, false)
  s.seen.add(1)
  assert.equal(s.canStep, true)
  assert.equal(s.canFinish, true)
  s.cut(0)
  s.time = s.spec.duration * .53
  s.tick(TUNE.step, s.spec.duration * .015, true, false)
  assert.equal(s.stage, 0)
  assert.equal(s.active, true)
  s.seen.add(1)
  s.tick(TUNE.step, s.spec.duration * .015, false, false)
  assert.equal(s.stage, 1)
})

test('contact grades separate stops and lens recoil without overriding a stronger simultaneous impact', () => {
  const fx = new ContactFeedback(), point = new V(3, 2, 1), heading = new V(1, 0, 0)
  assert.ok(impactProfiles.light.stop < impactProfiles.heavy.stop)
  assert.ok(impactProfiles.heavy.stop < impactProfiles.iai.stop)
  assert.ok(impactProfiles.iai.stop < impactProfiles.parry.stop)
  assert.ok(impactProfiles.parry.stop < impactProfiles.execute.stop)
  assert.equal(fx.begin('parry', point, heading), true)
  assert.equal(fx.begin('break', point, heading), false)
  assert.equal(fx.begin('execute', point, heading), true)
  assert.equal(fx.fov, -4.4)
  fx.tick(.14)
  assert.ok(fx.fov > 0 && fx.rim > 0)
  fx.tick(.2)
  assert.equal(Math.abs(fx.fov) + fx.rim + fx.shake, 0)
})
