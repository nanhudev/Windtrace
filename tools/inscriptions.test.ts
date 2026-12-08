import assert from 'node:assert/strict'
import test from 'node:test'
import { camps } from '../src/game/field'
import { meadowArea, meadowInscriptions, MeadowInscriptions } from '../src/game/inscriptions'
import { meadowSpawn, northOverlook } from '../src/world/terrain'

test('location names distinguish the return pass, six encounters and the northern overlook', () => {
  assert.equal(meadowArea(meadowSpawn.x, meadowSpawn.z), '归风口')
  assert.equal(meadowArea(northOverlook.x, northOverlook.z), '风坛北崖')
  for (const camp of camps) assert.equal(meadowArea(...camp.center), camp.name)
})

test('each relic can be read in place; the three roads open only after the duel', () => {
  const trail = new MeadowInscriptions()
  for (const stone of meadowInscriptions) {
    if (stone.id === 'horizon') {
      assert.equal(trail.update(stone.x, stone.z, false, true, .1), undefined)
      assert.equal(trail.reachedOverlook, false)
    }
    const won = stone.id === 'horizon'
    assert.equal(trail.update(stone.x, stone.z, won, true, .1), stone)
    assert.ok(trail.opacity > 0 && trail.opacity < 1)
    assert.equal(trail.update(stone.x, stone.z, won, true, 1.5), stone)
    assert.equal(trail.opacity, 1)
    assert.equal(trail.update(stone.x, stone.z, won, true, 1.2), stone)
    assert.ok(trail.opacity > 0 && trail.opacity < 1)
    assert.equal(trail.update(stone.x, stone.z, won, true, .3), undefined)
    assert.equal(trail.update(stone.x, stone.z, won, true, .1), undefined)
  }
  assert.equal(trail.reachedOverlook, true)
})

test('short combat interruptions leave new inscriptions readable without queueing distant text', () => {
  const trail = new MeadowInscriptions()
  const west = meadowInscriptions.find(stone => stone.id === 'grove')!
  assert.equal(trail.update(west.x, west.z, false, true, .15), west)
  assert.equal(trail.update(west.x, west.z, false, false, 5), undefined)
  assert.equal(trail.update(110, 80, false, true, 1), undefined)
  assert.equal(trail.update(west.x, west.z, false, true, .15), west)
})
