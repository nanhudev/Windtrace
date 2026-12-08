import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { Physics, initPhysics } from '../src/core/physics'
import { TUNE } from '../src/core/config'
import { height } from '../src/world/terrain'
before(async () => {
  await initPhysics()
})
function place(p: Physics, x: number, y: number, z: number) {
  const t = { x, y: y + 0.86, z }
  p.body.setTranslation(t, true)
  p.body.setNextKinematicTranslation(t)
  p.world.step()
  p.pos.set(x, y, z)
  p.previous.copy(p.pos)
  p.vel.set(0, 0, 0)
}
const step = (p: Physics, dx = 0, jump = false) =>
  p.tick(TUNE.step, dx, 0, jump, TUNE.move.speed, 0, TUNE.move.turn)
test('a buffered press just before landing triggers a fresh jump', () => {
  const p = new Physics()
  place(p, 0, height(0, 5) + 0.18, 5)
  p.grounded = false
  p.coyote = 0
  p.vel.y = -3
  step(p, 0, true)
  assert.ok(p.vel.y < 0)
  for (let i = 0; i < 12 && p.vel.y < 5; i++) step(p)
  assert.ok(p.vel.y > 5)
  p.world.free()
})
test('walking off a platform permits exactly one coyote jump', () => {
  const p = new Physics(),
    y = height(0, 5) + 2
  p.block(0, y, 5, 1.3, 0.25, 1.7)
  place(p, 0, y + 0.29, 5)
  for (let i = 0; i < 35; i++) step(p)
  assert.ok(p.grounded)
  for (let i = 0; i < 58 && p.grounded; i++) step(p, 1)
  assert.ok(!p.grounded)
  for (let j = 0; j < 3; j++) step(p, 1)
  step(p, 1, true)
  assert.ok(p.vel.y > 6)
  for (let i = 0; i < 9; i++) step(p, 1)
  const before = p.vel.y
  step(p, 1, true)
  assert.ok(p.vel.y < before)
  p.world.free()
})
test('static cover obstructs the camera and enemy spawn query', () => {
  const p = new Physics(),
    y = height(0, 1)
  p.block(0, y + 1, 1, 1, 1, 0.45)
  p.world.step()
  const result = p.cameraDistance(
    new Vector3(0, y + 1, 5),
    new Vector3(0, 0, -1),
    7,
  )
  assert.ok(result > 3 && result < 3.5)
  assert.equal(p.freeSpawn(0, 1), false)
  p.world.free()
})
