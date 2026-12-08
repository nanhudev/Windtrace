import assert from 'node:assert/strict'
import { test } from 'node:test'
import RAPIER from '@dimforge/rapier3d-compat'
import type { WebGLRenderer } from 'three'
import { initPhysics, Physics } from '../src/core/physics'
import { mountMap } from '../src/maps/mount'
import { ordinaryMotion, type Waypoint, type WorldMapModule } from '../src/maps/types'

const spawn: Waypoint = { id: 'spawn', name: 'Spawn', at: [30, 9, 24], look: [30, 20] }

function fixture(): WorldMapModule {
  return {
    id: 'shrine', name: 'Fixture', height: () => 4,
    getSpawn: () => spawn, getWaypoints: () => [spawn],
    build(_scene, renderer, physics) {
      renderer.toneMappingExposure = .9
      physics.createCollider(RAPIER.ColliderDesc.cuboid(4, .5, 4).setTranslation(30, 8.5, 24))
    },
    update() {}, dispose() {},
  }
}

test('a game actor uses the mounted map collision world, raised spawn, and traversal', async () => {
  await initPhysics()
  const renderer = { toneMappingExposure: 1 } as WebGLRenderer
  let disposed = 0
  const mounted = mountMap(() => ({ ...fixture(), dispose() { disposed++ } }), renderer)
  try {
    const actor = new Physics({ world: mounted.physics, height: mounted.map.height, spawn: spawn.at, size: 100,
      movement: () => ({ ...ordinaryMotion, speed: .5, pushX: 3, wind: .25 }) })
    assert.equal(actor.world, mounted.physics)
    assert.ok(Math.abs(actor.pos.y - 9.04) < .001)
    assert.equal(actor.height(30, 24), 4)
    for (let i = 0; i < 20; i++) actor.tick(1 / 120, 1, 0, false, 6, 0, 4)
    assert.equal(actor.traversal?.wind, .25)
    assert.ok(actor.pos.x > 30 && actor.pos.y > 8.9)
  } finally {
    mounted.dispose()
  }
  mounted.dispose()
  assert.equal(disposed, 1)
})

test('a failed map mount unwinds its map resources and restores exposure', async () => {
  await initPhysics()
  const renderer = { toneMappingExposure: 1.1 } as WebGLRenderer
  let disposed = false
  assert.throws(() => mountMap(() => ({
    ...fixture(),
    build(_scene, renderer) { renderer.toneMappingExposure = 2; throw Error('bad terrain') },
    dispose() { disposed = true },
  }), renderer), /bad terrain/)
  assert.equal(renderer.toneMappingExposure, 1.1)
  assert.equal(disposed, true)
})
