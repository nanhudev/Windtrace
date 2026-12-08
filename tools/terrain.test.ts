import assert from 'node:assert/strict'
import test, { before } from 'node:test'
import { TUNE } from '../src/core/config'
import { initPhysics, Physics } from '../src/core/physics'
import { boundaryWind, groundGrid, vistaGrid } from '../src/world/terrain'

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
    assert.equal(boundaryWind(58, 0), 0)
    assert.ok(boundaryWind(79, 0) > 0 && boundaryWind(79, 0) < 1)
    assert.equal(boundaryWind(TUNE.map.extent, 0), 1)
    physics.reset(70, 0)
    for (let i = 0; i < 600; i++) physics.tick(1 / 120, 1, 0, false, 9.4, 0, 12)
    assert.ok(physics.pos.x > 75 && physics.pos.x < TUNE.map.extent - 1)
    assert.ok(physics.grounded)
  } finally {
    physics.world.free()
  }
})
