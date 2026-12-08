import test from 'node:test'
import assert from 'node:assert/strict'
import { camps, fixedPosts, totalFoes, bossId } from '../src/game/field'

test('fixed posts keep the six camps, scout IDs and boss slot', () => {
  assert.equal(totalFoes, 13)
  assert.deepEqual(fixedPosts.flatMap(({ post }, i) => post[0] === 'wisp' ? [i + 1] : []), [9, 12])
  assert.equal(camps.length, 6)
  assert.equal(bossId, 13)
})
