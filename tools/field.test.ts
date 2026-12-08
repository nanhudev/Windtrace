import test from 'node:test'
import { boundaryWind, height } from '../src/world/terrain'
import assert from 'node:assert/strict'
import { camps, fixedPosts, totalFoes, bossId, closestCamp, journeyOrder, meadowHabitats } from '../src/game/field'

test('fixed posts keep the six camps, scout IDs and boss slot', () => {
  assert.equal(totalFoes, 13)
  assert.deepEqual(fixedPosts.flatMap(({ post }, i) => post[0] === 'wisp' ? [i + 1] : []), [9, 12])
  assert.equal(camps.length, 6)
  assert.equal(bossId, 13)
})

test('the west loop rejoins the arcades, and every saved enemy starts on its own fighting floor', () => {
  assert.deepEqual(journeyOrder,[0,1,4,3,2,5])
  assert.deepEqual(fixedPosts.map(({post}) => post[0]), [
    'roamer','roamer','beast','beast','roamer','beast','guardian',
    'roamer','wisp','guardian','beast','wisp','duelist',
  ])
  for (const {post:[,x,z],camp} of fixedPosts) {
    assert.equal(closestCamp(x,z), camp)
    assert.equal(boundaryWind(x,z), 0)
    assert.ok(Math.abs(height(x+1,z)-height(x-1,z)) < .1)
    assert.ok(Math.abs(height(x,z+1)-height(x,z-1)) < .1)
  }
  for (const [x,z,u,v] of [...meadowHabitats.flocks,...meadowHabitats.deer]) {
    assert.equal(boundaryWind(x,z), 0)
    assert.equal(boundaryWind(u,v), 0)
  }
})
