import assert from 'node:assert/strict'
import test from 'node:test'
import { chapterArea, inscriptions } from '../src/game/chapter-story'
import { camps } from '../src/game/field'
import { MeadowInscriptions } from '../src/game/inscriptions'
import { overlookSite } from '../src/world/chapter'

test('the side stelae, northern brink and all six camps keep distinct place names', () => {
  assert.equal(chapterArea(24, 25).name, '无名碑林')
  assert.equal(chapterArea(overlookSite.x, overlookSite.z).name, '风坛北崖')
  for (const c of camps) assert.equal(chapterArea(...c.center).name, c.name)
})

test('stones become remembered after a quiet reading and resume correctly after an interruption', () => {
  const trail = new MeadowInscriptions(), read = new Set<string>()
  for (const stone of inscriptions) {
    const { x, z } = stone.at
    const won = stone.id === 'bearings'
    if (stone.id === 'bearings' || stone.id === 'altar') {
      assert.equal(trail.update(x,z,!won,true,.25,read), undefined)
    }
    assert.equal(trail.update(x,z,won,true,.28,read), stone)
    assert.ok(trail.opacity > 0 && trail.opacity < 1)
    assert.equal(trail.update(x,z,won,false,4,read), undefined)
    assert.equal(read.has(stone.id), false)
    assert.equal(trail.update(95,50,won,true,.1,read), undefined)
    assert.equal(trail.update(x,z,won,true,1.5,read), stone)
    assert.ok(read.has(stone.id))
    assert.equal(trail.opacity, 1)
    assert.equal(trail.update(x,z,won,true,1.2,read), stone)
    assert.ok(trail.opacity > 0 && trail.opacity < 1)
    assert.equal(trail.update(x,z,won,true,.31,read), undefined)
    assert.equal(trail.update(x,z,won,true,.25,read), undefined)
  }
  assert.equal(read.size, 7)
})
