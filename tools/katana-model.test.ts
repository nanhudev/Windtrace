import assert from 'node:assert/strict'
import test from 'node:test'
import { DataTexture, Mesh, MeshPhysicalMaterial, Vector3 } from 'three'
import { buildTravelerWeapon } from '../src/actors/weapon-model'
import { katanaSectionScale, katanaSeat, katanaSocketLayout } from '../src/weapons/katana-layout'
import { travelerBladeTip } from '../src/actors/traveler-procedural'

test('the point, ridge and shallow sori survive a change of blade length', () => {
  for (const length of [.85, travelerBladeTip[2], 2.1]) {
    const { katana, saya } = buildTravelerWeapon(length)
    const steel = katana.getObjectByName('ChippedSteel')
    assert.ok(steel instanceof Mesh)
    const { position, normal, uv } = steel.geometry.attributes
    const ridgeNormals: Vector3[] = []
    let sori = 0, tipCount = 0
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i)
      const u = uv.getX(i), v = uv.getY(i)
      if (Math.abs(z - length) < 1e-6) {
        assert.ok(Math.hypot(x - travelerBladeTip[0], y) < 1e-6)
        tipCount++
      }
      if (u === 0 && v > .1 && v < .8)
        sori = Math.max(sori, katanaSectionScale*(.025 + .039 * v) - x)
      if (Math.abs(u - .30) < .001 && Math.abs(v - .445) < .02 && y > 0)
        ridgeNormals.push(new Vector3().fromBufferAttribute(normal, i))
    }
    assert.ok(tipCount > 0)
    assert.ok(Math.abs(sori - .013*katanaSectionScale) < .0001)
    assert.equal(ridgeNormals.length, 2)
    assert.ok(ridgeNormals[0].angleTo(ridgeNormals[1]) > .25)

    const liner = saya.getObjectByName('SayaLiner')
    assert.ok(liner instanceof Mesh)
    liner.geometry.computeBoundingBox()
    // The entire inserted blade stops above the closed end of the saya.
    assert.ok(katanaSocketLayout.scabbardMouth[1] + katanaSeat - length > liner.geometry.boundingBox!.min.y + .01)
  }
})

test('the honed edge reflects a narrower highlight than the satin ridge and emits no light', () => {
  const { katana } = buildTravelerWeapon(travelerBladeTip[2])
  const steel = katana.getObjectByName('ChippedSteel')
  assert.ok(steel instanceof Mesh && steel.material instanceof MeshPhysicalMaterial)
  assert.equal(steel.material.emissive.getHex(), 0)
  assert.equal(steel.material.emissiveMap, null)
  assert.ok(steel.material.roughnessMap instanceof DataTexture)
  const { data, width, height } = steel.material.roughnessMap.image
  const roughness = (u: number, y: number) =>
    data![4 * (y * width + Math.round((width - 1) * u)) + 1] / 255
  for (let row = 0; row < height; row += 11)
    assert.ok(roughness(.26, row) - roughness(.99, row) > .12)
})
