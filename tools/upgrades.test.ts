import test from 'node:test'
import assert from 'node:assert/strict'
import {
  drawThree,
  upgrades,
  waveKinds,
  type Upgrade,
} from '../src/game/upgrades'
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
test('different seeds vary encounters while preserving the final swordsman', () => {
  const variants = new Set<string>()
  for (let n = 0; n < 12; n++) {
    const r = rng(n * 80421)
    variants.add(JSON.stringify([1, 2, 3, 4].map((w) => waveKinds(w, r))))
    assert.ok(waveKinds(4, r).includes('duelist' as never))
  }
  assert.ok(variants.size > 5)
})
