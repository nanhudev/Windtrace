import assert from 'node:assert/strict'
import test, { before } from 'node:test'
import { Scene } from 'three'
import { foes } from '../src/actors/enemy'
import { TUNE } from '../src/core/config'
import { fixedPosts } from '../src/game/field'
import { Sculpt } from '../src/world/scenery'
import { initPhysics, Physics } from '../src/core/physics'
import { boundaryWind, groundGrid, height, meadowSpawn, northOverlook, roadCenter, towerSite, vistaGrid } from '../src/world/terrain'

before(initPhysics)

test('every playable terrain edge shares a face with the outer landscape', () => {
  const ground = groundGrid()
  const vista = vistaGrid()
  const segments = TUNE.map.segments
  const stride = segments + 1
  assert.deepEqual(vista.p.subarray(0, ground.p.length), ground.p)
  assert.deepEqual(vista.ix.subarray(0, ground.ix.length), ground.ix)
  const seen = new Set<string>()
  const total = ground.p.length / 3
  const edge = (a: number, b: number) => [Math.min(a, b), Math.max(a, b)].join(',')
  for (let i = ground.ix.length; i < vista.ix.length; i += 3) {
    const [a, b, c] = vista.ix.subarray(i, i + 3)
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      if (u < total && v < total) seen.add(edge(u, v))
    }
  }
  for (let i = 0; i < segments; i++) {
    assert.ok(seen.has(edge(i, i + 1)))
    assert.ok(seen.has(edge(i + stride * segments, i + stride * segments + 1)))
    assert.ok(seen.has(edge(i * stride, (i + 1) * stride)))
    assert.ok(seen.has(edge(i * stride + segments, (i + 1) * stride + segments)))
  }
})

test('an outward sprint meets a gradual return wind before the terrain collider ends', () => {
  const physics = new Physics()
  try {
    assert.equal(boundaryWind(northOverlook.x, northOverlook.z), 0)
    assert.ok(boundaryWind(134, 0) > 0 && boundaryWind(134, 0) < 1)
    assert.equal(boundaryWind(TUNE.map.extent, 0), 1)
    physics.reset(124, 0)
    for (let i = 0; i < 600; i++) physics.tick(1 / 120, 1, 0, false, 9.4, 0, 12)
    assert.ok(physics.pos.x > 130 && physics.pos.x < TUNE.map.extent - 1)
    assert.ok(physics.grounded)
  } finally {
    physics.world.free()
  }
})

test('the old road is continuously runnable, from the southern shoulder to the northern lip', () => {
  assert.equal(TUNE.map.extent * 2, 280)
  assert.equal(roadCenter(meadowSpawn.z), meadowSpawn.x)
  const summit = height(northOverlook.x,northOverlook.z)
  assert.ok(summit > height(meadowSpawn.x,meadowSpawn.z) + 8)
  assert.ok(summit > height(northOverlook.x,-155) + 10)
  for (let z = meadowSpawn.z; z > northOverlook.z; z--) {
    const x = roadCenter(z), next = roadCenter(z-1)
    const grade = Math.abs(height(x,z)-height(next,z-1)) / Math.hypot(next-x,1)
    assert.ok(grade < .42, `road grade ${grade} at z=${z}`)
    assert.equal(boundaryWind(x,z), 0)
  }
})

test('the tower crown clears terrain from the southern saddle and both wings', () => {
  const crown = height(towerSite.x,towerSite.z) + towerSite.crown
  for (const [x,z] of [[meadowSpawn.x,meadowSpawn.z], [-53,-31], [51,-43], [-64,-67]]) {
    const eye = height(x,z) + 1.55
    for (let i = 1; i < 100; i++) {
      const t = i/100
      const ground = height(x+(towerSite.x-x)*t, z+(towerSite.z-z)*t)
      assert.ok(eye+(crown-eye)*t > ground)
    }
  }
})

test('the built arcades and summit stairs leave the approach and all 13 enemy posts clear', () => {
  const physics = new Physics()
  try {
    new Sculpt(new Scene(), physics).build()
    physics.reset(roadCenter(-38), -38)
    for (const {post: [kind,x,z]} of fixedPosts) {
      assert.ok(physics.enemySpawn(x,z,foes[kind].r), `blocked ${kind} post at ${x},${z}`)
    }
    // A raised uphill face previously stopped an ordinary sprint at z=-84.
    for (let i = 0; i < 1300 && physics.pos.z > -103; i++) {
      const nextZ = physics.pos.z - 2
      const dx = roadCenter(nextZ) - physics.pos.x, length = Math.hypot(dx, 2)
      physics.tick(TUNE.step, dx/length, -2/length, false, TUNE.move.speed, 0, TUNE.move.turn)
    }
    assert.ok(physics.pos.z <= -103, `approach stopped at ${physics.pos.toArray()}`)
    assert.ok(physics.grounded)
  } finally {
    physics.world.free()
  }
})
