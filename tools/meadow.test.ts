import assert from 'node:assert/strict'
import test from 'node:test'
import { InstancedMesh, PerspectiveCamera, Scene, Vector3 } from 'three'
import { TUNE } from '../src/core/config'
import { sunDirection } from '../src/render/daylight'
import { Meadow } from '../src/world/meadow'
import { height } from '../src/world/terrain'
import { snapSunTarget } from '../src/world/world'

test('the meadow streams the same planted clusters on return trips to the far sides of the chapter', () => {
  const scene = new Scene(), meadow = new Meadow(scene, [])
  const mesh = scene.getObjectByName('MeadowFoliage') as InstancedMesh
  const camera = new PerspectiveCamera(65, 16/9, .1, TUNE.camera.far)
  const sample = (x: number, z: number) => {
    const focus = new Vector3(x, height(x,z), z)
    camera.position.copy(focus).add(new Vector3(0, 2, 3))
    camera.lookAt(x, focus.y, z - 9)
    meadow.update(1, focus, 0, camera, false)
    assert.ok(mesh.count < mesh.instanceMatrix.count)
    const near: number[] = []
    const matrix = mesh.instanceMatrix.array
    for (let i = 0; i < mesh.count; i++) {
      const tx = matrix[i*16+12], tz = matrix[i*16+14]
      if ((tx-x)**2+(tz-z)**2 < 10**2) near.push(tx,tz)
    }
    assert.ok(near.length > 60, `Missing near blades at (${x}, ${z})`)
    return near
  }
  const north = sample(35,-116)
  sample(-109,-55)
  sample(107,62)
  sample(-32,102)
  assert.deepEqual(sample(35,-116), north)
})

test('shadow targets stay on the light-space texel grid at each quality on inclined terrain', () => {
  const right = new Vector3().crossVectors(new Vector3(0,1,0),sunDirection).normalize()
  const up = new Vector3().crossVectors(sunDirection,right)
  for (const size of [1024,2048,3072]) {
    const texel = 106 / size
    for (const [x,z] of [[0,72],[-53,-31],[51,-43],[12,-114]]) {
      const player = new Vector3(x,height(x,z),z)
      const snapped = snapSunTarget(new Vector3(),player,size)
      assert.ok(snapped.distanceTo(player) <= texel * Math.SQRT1_2 + 1e-8)
      for (const axis of [right,up]) {
        const coord = snapped.dot(axis)/texel
        assert.ok(Math.abs(coord-Math.round(coord)) < 1e-8)
      }
    }
  }
})
