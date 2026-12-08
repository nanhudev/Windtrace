import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { Growth } from '../src/game/field'
import { WindGauge, decodeWind } from '../src/game/wind-arts'
import { WindMoves, inReleaseFan } from '../src/game/wind-moves'
import { techniqueChoices, techniqueLink, techniques, type Technique } from '../src/game/techniques'
import { height } from '../src/world/terrain'

test('wind marks unlock arts at their levels and spend whole marks without accumulating a rounding debt', () => {
  const wind = new WindGauge()
  assert.equal(wind.energy, 34)
  assert.equal(wind.pips, 1)
  assert.ok(wind.ready('slash', 1, false))
  assert.ok(wind.ready('pursuit', 1, false))
  wind.gain(66)
  assert.equal(wind.spend('repulse', 1, false), false)
  assert.equal(wind.spend('release', 2, false), false)
  assert.ok(wind.spend('repulse', 2, false))
  assert.equal(wind.energy, 67)
  assert.ok(wind.spend('pursuit', 1, false))
  assert.equal(wind.energy, 34)
  assert.ok(wind.spend('slash', 1, false))
  assert.equal(wind.energy, 0)
  assert.ok(wind.spend('slash', 1, true))
  assert.equal(wind.energy, 0)
  assert.equal(wind.snapshot(1, false, .5).skills[0].cooldownRemaining, 4)
  wind.gain(99)
  assert.equal(wind.spend('release', 3, false), false)
  wind.gain(1)
  assert.ok(wind.spend('release', 3, false))
  assert.equal(wind.energy, 0)
})

test('quiet recovery stops at the opening mark and wind checkpoints retain bounded cooldowns', () => {
  const wind = new WindGauge()
  wind.spend('pursuit', 1, false)
  wind.tick(6, true)
  assert.equal(wind.energy, 0)
  wind.tick(1.5, false)
  assert.ok(Math.abs(wind.energy - .9) < 1e-8)
  wind.tick(8, false)
  assert.equal(wind.energy, 34)
  wind.restore(decodeWind({ energy: 55, cooldowns: { slash: 99, pursuit: -2, release: Infinity } }))
  assert.equal(wind.energy, 55)
  assert.equal(wind.snapshot(1, true, 0).skills[0].cooldownRemaining, 4)
  const snapshot = wind.snapshot(3, true, 0)
  assert.ok(Object.isFrozen(snapshot) && Object.isFrozen(snapshot.skills) && Object.isFrozen(snapshot.skills[0]))
  wind.resetCooldown('slash')
  assert.equal(snapshot.skills[0].cooldownRemaining, 4)
  assert.equal(wind.snapshot(1, true, 0).skills[0].cooldownRemaining, 0)
})

test('restoring duplicate traits spends two choices and preserves legacy techniques', () => {
  const growth = new Growth()
  growth.restore(400, ['piercing', 'piercing', 'piercing', 'resonance'])
  assert.deepEqual(growth.selections, ['piercing', 'piercing', 'resonance'])
  assert.equal(growth.rank('piercing'), 2)
  assert.equal(growth.pending, 1)
  assert.ok(growth.learned.has('resonance'))
  assert.equal(growth.choices(1).length, 3)
  assert.ok(!growth.choices(1).includes('piercing'))
})

test('piercing travels ten metres along either slope and the ultimate fan rejects adjacent targets', () => {
  const moves = new WindMoves()
  for (const [start, sign] of [[-43, 1], [-34, -1]]) {
    const x = -29, facing = sign > 0 ? 0 : Math.PI
    const origin = new Vector3(x, height(x, start), start)
    const arc = moves.front('piercing', origin, facing).arc
    const targetZ = start + sign * 9.6
    const foot = new Vector3(x + .35, height(x + .35, targetZ), targetZ)
    let hits = 0
    while (!arc.ended) {
      arc.advance(1 / 120)
      for (const point of arc.front) assert.ok(Math.abs(point.y - height(point.x, point.z) - .95) < 1e-7)
      if (arc.contact(foot, .34, 1.6, new Vector3())) hits++
    }
    assert.ok(hits > 0)
    assert.equal(arc.distance, 10)
    assert.ok(inReleaseFan(origin, facing, foot, .34))
    assert.ok(!inReleaseFan(origin, facing, new Vector3(x + 3, foot.y, foot.z), .34))
    assert.ok(!inReleaseFan(origin, facing, new Vector3(x, foot.y, start - sign), .34))
  }
})

test('all sixteen cards can enter a first draw with distinct schools and learned partners are offered next', () => {
  const drawn = new Set<Technique>()
  for (let seed = 0; seed < 128; seed++) {
    const choices = techniqueChoices(seed, 0, new Map())
    assert.deepEqual(choices.map(id => techniques[id].style), ['iai', 'wind', 'wave'])
    choices.forEach(id => drawn.add(id))
  }
  assert.deepEqual([...drawn].sort(), Object.keys(techniques).sort())
  const pairings = [
    ['resonance', 'stillwater'], ['afterimage', 'vortex'], ['whitewake', 'chainstar'],
  ] as const
  for (const pair of pairings) {
    for (const [known, partner] of [pair, [pair[1], pair[0]]] as const) {
      const ranks = new Map<Technique, number>([[known, 1]])
      assert.ok(techniqueChoices(143, 1, ranks).includes(partner))
      assert.ok(techniqueLink(partner, new Set([known])))
    }
  }
})

test('the enhanced diagonal sweep hits its widened flank and preserves its far boundary', () => {
  const moves = new WindMoves()
  const x = -29, z = -43
  const origin = new Vector3(x, height(x, z), z)
  const targets = [[.1, 2], [3.4, 4.6], [0, 6.1], [4.95, 4.2], [0, 7.1]].map(([dx, dz]) =>
    new Vector3(x + dx, height(x + dx, z + dz), z + dz))
  for (const enhanced of [false, true]) {
    const arc = moves.front('slash', origin, 0, enhanced).arc
    const contact = new Vector3(), hit = new Set<number>()
    while (!arc.ended) {
      arc.advance(1 / 120)
      targets.forEach((foot, index) => {
        if (arc.contact(foot, .28, 1.6, contact)) hit.add(index)
      })
    }
    assert.deepEqual([...hit].sort(), enhanced ? [0, 1, 2] : [0])
  }
})
