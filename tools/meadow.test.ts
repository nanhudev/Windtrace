import assert from 'node:assert/strict'
import test from 'node:test'
import { InstancedMesh, PerspectiveCamera, Scene, Vector3 } from 'three'
import { archSites, campSites, overlookSite, spawnSite } from '../src/world/chapter'
import { Meadow } from '../src/world/meadow'
import { groundSurface } from '../src/world/terrain'

test('grass streams rooted clumps at the pass, across both wings and beyond the tower', () => {
  const scene = new Scene()
  const meadow = new Meadow(scene, [])
  const mesh = scene.getObjectByName('MeadowFoliage')
  assert.ok(mesh instanceof InstancedMesh)
  const camera = new PerspectiveCamera(72, 16 / 9, .09, 760)
  const player = new Vector3()
  const sample = (site: { x: number; z: number }) => {
    player.set(site.x, groundSurface(site.x, site.z), site.z)
    camera.position.copy(player)
    camera.position.y += 2
    camera.lookAt(site.x, player.y, site.z - 7)
    meadow.update(1, player, 0, camera, false)
    assert.ok(mesh.count < mesh.instanceMatrix.count, 'grass upload exceeded its fixed GPU capacity')
    const nearby: number[] = []
    const matrices = mesh.instanceMatrix.array
    for (let i = 0; i < mesh.count; i++) {
      const offset = 16 * i + 12
      const x = matrices[offset], y = matrices[offset+1], z = matrices[offset+2]
      if (Math.hypot(x-site.x,z-site.z) > 12) continue
      assert.ok(Math.abs(y + .018 - groundSurface(x,z)) < .002, 'blade detached from triangle')
      nearby.push(...matrices.subarray(16*i,16*(i+1)))
    }
    assert.ok(nearby.length > 12*16, 'visible nearby plots disappeared at ' + JSON.stringify(site))
    return nearby
  }
  sample(spawnSite)
  const grove = sample(campSites[1])
  for (const site of [campSites[2], archSites[2], campSites[4], overlookSite]) sample(site)
  assert.deepEqual(sample(campSites[1]), grove, 'the same grove must upload identical rooted clumps on return')
})
