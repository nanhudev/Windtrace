import assert from 'node:assert/strict'
import test, { before } from 'node:test'
import { Scene, Vector3 } from 'three'
import { foes } from '../src/actors/enemy'
import { fixedPosts } from '../src/game/field'
import { Sculpt } from '../src/world/scenery'
import { TUNE } from '../src/core/config'
import { initPhysics, Physics } from '../src/core/physics'
import { archSites, campSites, overlookSite, spawnSite, towerSite } from '../src/world/chapter'
import { boundaryWind, groundGrid, groundSurface, roadCenter, vistaGrid } from '../src/world/terrain'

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
    assert.equal(boundaryWind(126, 0), 0)
    assert.ok(boundaryWind(135, 0) > 0 && boundaryWind(135, 0) < 1)
    assert.equal(boundaryWind(TUNE.map.extent, 0), 1)
    physics.reset(125, 0)
    for (let i = 0; i < 600; i++) physics.tick(1 / 120, 1, 0, false, 9.4, 0, 12)
    assert.ok(physics.pos.x > 132 && physics.pos.x < TUNE.map.extent - 1)
    assert.ok(physics.grounded)
  } finally {
    physics.world.free()
  }
})

test('the grade through all three archways is runnable and the tower clears the terrain skyline', () => {
  for (const p of [spawnSite, ...archSites, campSites[5], overlookSite]) {
    assert.equal(roadCenter(p.z), p.x)
    assert.equal(boundaryWind(p.x, p.z), 0)
  }
  const towerTop = groundSurface(towerSite.x, towerSite.z) + towerSite.crown
  for (const site of [spawnSite, ...campSites]) {
    const eye = groundSurface(site.x, site.z) + 1.65
    for (let i = 1; i < 100; i++) {
      const t = i / 100
      const x = site.x + (towerSite.x - site.x) * t
      const z = site.z + (towerSite.z - site.z) * t
      assert.ok(eye + (towerTop - eye) * t > groundSurface(x, z))
    }
  }
  const step = .5
  for (let z: number = spawnSite.z; z > overlookSite.z; z -= step) {
    const px = roadCenter(z), nx = roadCenter(z - step)
    const rise = Math.abs(groundSurface(px, z) - groundSurface(nx, z - step))
    assert.ok(rise < .45 * Math.hypot(step, nx - px), `steep road at ${z}`)
  }
})

test('plant roots match the collision surface across the pass, wings and cliff', () => {
  const physics = new Physics()
  const point = new Vector3(), normal = new Vector3()
  try {
    for (const site of [spawnSite, ...campSites, overlookSite, { x: 124, z: 93 }]) {
      for (const offset of [-.91, .31, 1.73]) {
        const x = site.x + offset, z = site.z + offset * .5
        const floor = groundSurface(x, z)
        point.set(x, floor, z)
        assert.ok(physics.footGround(point, normal, floor))
        assert.ok(Math.abs(point.y - .008 - floor) < .002)
      }
    }
  } finally {
    physics.world.free()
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
