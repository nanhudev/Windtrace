import test from 'node:test'
import assert from 'node:assert/strict'
import { camps, totalFoes, Growth } from '../src/game/field'

test('fixed posts award experience and level up at the authored thresholds', () => {
  assert.equal(totalFoes, 13)
  assert.equal(camps.length, 6)
  const g = new Growth()
  assert.equal(g.award('roamer', true).value, 30)
  assert.equal(g.award('roamer', false).levels, 1)
  assert.equal(g.xp, 5)
  const rest = new Growth()
  for (const c of camps.slice(0, -1))
    for (const [type] of c.posts) rest.award(type, false)
  assert.equal(rest.level, 5)
  assert.equal(rest.next, 0)
  rest.reset()
  assert.equal(rest.earned, 0)
  assert.equal(rest.level, 1)
})
