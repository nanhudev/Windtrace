import test from 'node:test'
import assert from 'node:assert/strict'
import { camps, fixedPosts, totalFoes, bossId, journeyOrder, meadowHabitats } from '../src/game/field'

import { campSites } from '../src/world/chapter'
import { boundaryWind, groundSurface } from '../src/world/terrain'

test('fixed posts keep the six camps, scout IDs and boss slot', () => {
  assert.equal(totalFoes, 13)
  assert.deepEqual(fixedPosts.flatMap(({ post }, i) => post[0] === 'wisp' ? [i + 1] : []), [9, 12])
  assert.equal(camps.length, 6)
  assert.equal(bossId, 13)
})

test('patrol posts have level fighting space and the route visits all six fields', () => {
  assert.deepEqual([...journeyOrder].sort(), [0, 1, 2, 3, 4, 5])
  assert.equal(journeyOrder.at(-1), camps.length - 1)
  for (const [i, camp] of camps.entries()) {
    const { x, z } = campSites[i]
    assert.deepEqual(camp.center, [x, z])
    for (const [, px, pz, patrol] of camp.posts) {
      assert.ok(Math.hypot(px - x, pz - z) + patrol < camp.sight / 2)
      assert.equal(boundaryWind(px, pz), 0)
      assert.ok(Math.abs(groundSurface(px, pz) - groundSurface(x, z)) < .08)
    }
  }
  for (const [x, z, rx, rz] of [...meadowHabitats.deer, ...meadowHabitats.flocks]) {
    assert.equal(boundaryWind(x, z) + boundaryWind(rx, rz), 0)
    assert.ok(Math.abs(groundSurface(rx, rz) - groundSurface(x, z)) < 3)
  }
})
