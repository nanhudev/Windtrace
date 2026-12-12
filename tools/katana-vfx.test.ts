import test from 'node:test'
import assert from 'node:assert/strict'
import { InstancedBufferGeometry, Mesh, Object3D, Scene, ShaderMaterial, Vector3 } from 'three'
import { Effects } from '../src/render/effects'
import { impactProfiles } from '../src/game/impact'

function setup() {
  const scene = new Scene()
  const effects = new Effects(scene)
  const stream = scene.getObjectByName('Steel filings and ground dust') as Mesh<InstancedBufferGeometry, ShaderMaterial>
  assert.ok(stream)
  return { effects, stream, geo: stream.geometry }
}

test('parry cross and directional filings share one batch; only the filings travel during hitstop', () => {
  const { effects, geo, stream } = setup()
  const contact = new Vector3(.75, .57, -.875)
  const direction = new Vector3(.96, .05, .28).normalize()
  const location = new Vector3()
  const sample = (index: number) => location.fromBufferAttribute(geo.attributes.center,index)
  effects.signals.weaponImpact(contact, direction, 'parry')
  effects.update(0,0)
  const flash = geo.instanceCount-1
  assert.equal(flash,impactProfiles.parry.sparks)
  assert.equal(geo.attributes.state.getZ(flash),4)
  assert.ok(sample(flash).distanceTo(contact) < 1e-6)
  effects.update(0,.029)
  assert.ok(sample(flash).distanceTo(contact) < 1e-6)
  assert.ok(sample(0).distanceTo(contact) > .08)
  effects.setReduced(true)
  assert.ok(stream.material.uniforms.glare.value < .6)
  effects.update(0,.014)
  assert.equal(geo.instanceCount,flash)
  effects.resetField()
  effects.signals.weaponImpact(contact, direction, 'parry')
  effects.update(0,0)
  assert.equal(geo.instanceCount, Math.ceil(impactProfiles.parry.sparks * .56)+1)
})

test('only a precise parry emits two hot fans, including on a vertical strike', () => {
  const { effects, geo } = setup()
  const at = new Vector3(0,1,0), vertical = new Vector3(0,-1,0)
  effects.signals.weaponImpact(at,vertical,'guard')
  effects.update(0,0)
  assert.ok(geo.attributes.tint.getX(0) <= 1)
  effects.resetField()
  effects.signals.weaponImpact(at,vertical,'parry')
  effects.update(0,0)
  assert.ok(geo.attributes.tint.getX(1) > 2*geo.attributes.tint.getY(1))
  assert.ok(geo.attributes.velocity.getX(0) * geo.attributes.velocity.getX(1) < 0)
  effects.update(0,.4)
  assert.equal(geo.instanceCount,0)
})

test('a sheath latch reflects only at the mouth and clears without a trailing spark', () => {
  const { effects, geo } = setup()
  const mouth = new Object3D()
  mouth.position.set(-.25,.75,.5)
  mouth.rotation.y = .54
  effects.sheathGlint(mouth,true)
  effects.update(0,0)
  assert.equal(geo.instanceCount,4)
  for (let i=0; i<geo.instanceCount; i++) {
    const rim = mouth.worldToLocal(new Vector3().fromBufferAttribute(geo.attributes.center,i))
    assert.ok(Math.abs(rim.y+.010) < 1e-5)
    assert.ok(rim.length() < .09 && rim.length() > .019)
    assert.ok(geo.attributes.state.getX(i) < .046)
  }
  effects.update(0,.036)
  assert.equal(geo.instanceCount,0)
})
