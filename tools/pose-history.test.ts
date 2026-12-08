import assert from 'node:assert/strict'
import test from 'node:test'
import { Object3D } from 'three'
import { PoseHistory } from '../src/actors/pose-history'

test('render samples blend the whole pose and leave fixed-step transforms intact', () => {
  const root = new Object3D(), arm = new Object3D()
  root.add(arm)
  const history = new PoseHistory([root, arm])
  history.capture()
  root.position.z = 0.08
  arm.rotation.x = 0.2
  history.capture()
  for (const alpha of [0, 1 / 3, 2 / 3, 0.93].reverse()) {
    history.display(alpha)
    assert.ok(Math.abs(root.position.z - 0.08 * alpha) < 1e-10)
    assert.ok(Math.abs(arm.rotation.x - 0.2 * alpha) < 1e-9)
    history.restore()
    assert.equal(root.position.z, 0.08)
    assert.ok(Math.abs(arm.rotation.x - 0.2) < 1e-9)
  }
})

test('reparenting at the scabbard keeps render interpolation in the new local space', () => {
  const sheath = new Object3D(), hand = new Object3D(), blade = new Object3D()
  sheath.add(blade)
  blade.position.z = 0.95
  const history = new PoseHistory([blade])
  history.capture()
  hand.add(blade)
  blade.position.set(0, 0, 0)
  history.capture()
  history.display(0.3)
  assert.equal(blade.parent, hand)
  assert.equal(blade.position.length(), 0)
})
