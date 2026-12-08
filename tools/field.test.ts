import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { height } from '../src/world/terrain'
import { GroundArc } from '../src/game/technique-combat'
import { techniqueTune, techniques, type Technique } from '../src/game/techniques'
import { camps, fixedPosts, totalFoes, Growth } from '../src/game/field'

test('fixed posts award experience and level up at the authored thresholds', () => {
  assert.equal(totalFoes, 13)
  assert.deepEqual(fixedPosts.flatMap(({ post }, i) => post[0] === 'wisp' ? [i + 1] : []), [9, 12])
  assert.equal(camps.length, 6)
  const g = new Growth()
  const clear = (index: number) => {
    for (const [kind] of camps[index].posts) g.award(kind, false)
  }
  assert.equal(g.next, 45)
  clear(0)
  assert.equal(g.earned, 52)
  assert.equal(g.level, 2)
  assert.equal(g.xp, 7)
  assert.equal(g.pending, 1)
  clear(3)
  clear(1)
  assert.equal(g.level, 4)
  clear(2)
  clear(4)
  assert.equal(g.earned, 458)
  assert.equal(g.level, 5)
  assert.equal(g.next, 210)
  clear(5)
  assert.equal(g.level, 6)
  g.reset()
  assert.equal(g.earned, 0)
  assert.equal(g.level, 1)
})

test('technical experience can cross two thresholds and choices spend exactly one level each', () => {
  const g = new Growth(), seed = 123
  assert.deepEqual(g.award('roamer', false), { value: 26, bonus: 0, levels: 0 })
  assert.deepEqual(g.award('guardian', true), { value: 94, bonus: 19, levels: 2 })
  assert.equal(g.pending, 2)
  const first = g.choices(seed)
  assert.equal(new Set(first).size, 3)
  assert.deepEqual(g.choices(seed), first)
  const absent = (Object.keys(techniques) as Technique[]).find(id => !first.includes(id))!
  assert.equal(g.learn(seed, absent), false)
  assert.ok(g.learn(seed, first[0]))
  assert.equal(g.pending, 1)
  const remaining = g.choices(seed)
  assert.equal(new Set(remaining).size, 3)
  const restored = new Growth()
  restored.restore(g.earned, g.selections)
  assert.deepEqual(restored.choices(seed), remaining)
  assert.ok(restored.learn(seed, remaining[1]))
  assert.equal(restored.pending, 0)
  assert.equal(restored.selections.length, 2)
  assert.deepEqual(restored.choices(seed), [])
})

test('a nine-metre ground arc uses the surface for both height and hit checks on opposite slopes', () => {
  const stroke = {
    resonant: false, chargingStride: false, cloudbreak: false,
    landed: false, sentWave: true, chained: false,
  }
  for (const [startZ, facing, direction] of [[-43, 0, 1], [-34, Math.PI, -1]]) {
    const x = -29
    const arc = new GroundArc(new Vector3(x, height(x, startZ), startZ), facing, stroke)
    const ground = (side: number, distance: number, lift = 0) => {
      const z = startZ + direction * distance
      return new Vector3(x + side, height(x + side, z) + lift, z)
    }
    const feet = [
      ground(-4.1, 3.3), ground(-2.2, 5), ground(0, 8.8), ground(4.1, 6.6),
      ground(5.3, 4), ground(0, 10), ground(0, 4, 2),
    ]
    const hit = new Set<number>()
    const contact = new Vector3()
    assert.ok(direction * (height(x, startZ + direction * 8) - height(x, startZ)) > 0.6)
    while (!arc.ended) {
      arc.advance(1 / 120)
      for (const point of arc.front)
        assert.ok(Math.abs(point.y - height(point.x, point.z) - techniqueTune.wave.height) < 1e-8)
      feet.forEach((foot, i) => {
        if (arc.contact(foot, 0.27, 1.6, contact)) hit.add(i)
      })
    }
    assert.equal(arc.distance, 9)
    assert.deepEqual([...hit].sort(), [0, 1, 2, 3])
  }
})
