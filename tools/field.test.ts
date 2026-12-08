import test from 'node:test'
import assert from 'node:assert/strict'
import { bossId, camps, fixedPosts, totalFoes } from '../src/game/field'

test('the field keeps its stable encounter and archer IDs', () => {
  assert.equal(totalFoes, 13)
  assert.deepEqual(fixedPosts.flatMap(({ post }, i) => post[0] === 'wisp' ? [i + 1] : []), [9, 12])
  assert.equal(camps.length, 6)
  assert.equal(bossId, 13)
  assert.equal(fixedPosts[bossId - 1].post[0], 'duelist')
})
