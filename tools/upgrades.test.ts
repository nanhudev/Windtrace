import test from 'node:test'
import assert from 'node:assert/strict'
import { drawThree, upgrades, type Upgrade } from '../src/game/upgrades'
import { rng } from '../src/core/config'
test('reward offers are distinct, reproducible and avoid owned upgrades', () => {
  const seen = new Set<Upgrade>()
  for (let n = 1; n < 220; n++) {
    const owned = new Set<Upgrade>(['haste']),
      a = drawThree(owned, rng(n)),
      b = drawThree(owned, rng(n))
    assert.deepEqual(a, b)
    assert.equal(new Set(a.map((e) => e.id)).size, 3)
    assert.ok(a.every((e) => !owned.has(e.id)))
    for (const e of drawThree(new Set(), rng(n * 197))) seen.add(e.id)
  }
  assert.equal(seen.size, upgrades.length)
})
test('fixed posts and experience thresholds persist independently of card randomness', async () => {
  const { camps, totalFoes, Growth } = await import('../src/game/field')
  assert.equal(totalFoes, 13)
  assert.equal(camps.length, 6)
  const g = new Growth()
  assert.equal(g.award('roamer', true).value, 30)
  assert.equal(g.award('roamer', false).levels, 1)
  assert.equal(g.xp, 5)
  assert.equal(g.pending, 1)
  const rest = new Growth()
  for (const c of camps.slice(0, -1))
    for (const [type] of c.posts) rest.award(type, false)
  assert.equal(rest.level, 5)
  assert.equal(rest.pending, 4)
  rest.reset()
  assert.equal(rest.earned, 0)
  assert.equal(rest.level, 1)
})
