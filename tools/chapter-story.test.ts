import assert from 'node:assert/strict'
import test from 'node:test'
import { chapterArea, inscriptionAt } from '../src/game/chapter-story'
import { memorySite, overlookSite, spawnSite } from '../src/world/chapter'

test('the pass has its own name before the first camp, and the erased stele reads once', () => {
  assert.equal(chapterArea(spawnSite.x, spawnSite.z).name, '归风口')
  assert.equal(chapterArea(2, 20).name, '风息古道')
  const seen = new Set<string>()
  const entry = inscriptionAt(memorySite.x, memorySite.z, false, seen)!
  assert.equal(entry.id, 'grove')
  seen.add(entry.id)
  assert.equal(inscriptionAt(memorySite.x, memorySite.z, false, seen), undefined)
})

test('the three bearings appear at the north overlook after the duel', () => {
  const { x, z } = overlookSite
  assert.equal(inscriptionAt(x, z, false, new Set()), undefined)
  assert.equal(inscriptionAt(x, z, true, new Set())?.id, 'bearings')
})
