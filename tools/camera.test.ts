import assert from 'node:assert/strict'
import test, { before } from 'node:test'
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, PerspectiveCamera, Vector3 } from 'three'
import type { Enemy } from '../src/actors/enemy'
import { TUNE } from '../src/core/config'
import { initPhysics, Physics } from '../src/core/physics'
import { ChaseCamera } from '../src/render/camera'
import { EnemyVisibility } from '../src/render/enemy-visibility'
import { CutsceneDirector } from '../src/cinematic/director'
import { openingFeet, storyboard } from '../src/cinematic/prairie-flight'
import { EntryShot } from '../src/render/entry-shot'
import { height } from '../src/world/terrain'
import { spawnSite } from '../src/world/chapter'

before(initPhysics)

test('the title shot hands off position, angle and lens at the end of its 1.1 second flight', () => {
  const physics = new Physics()
  const title = new PerspectiveCamera(48, 16 / 9, .09, 320)
  const chase = new PerspectiveCamera(72, 16 / 9, .09, 320)
  const entry = new EntryShot()
  const ground = height(spawnSite.x, spawnSite.z)
  title.position.set(spawnSite.x + 1.6, ground + 2.15, spawnSite.z + 3.9)
  title.lookAt(spawnSite.x - 1.2, ground + 1.76, spawnSite.z + .1)
  chase.position.set(spawnSite.x + 1.02, ground + 3.32, spawnSite.z + 5.08)
  chase.lookAt(spawnSite.x + 1.02, ground + 1.55, spawnSite.z - 5)
  entry.start(title, chase)
  let previous = entry.move(0, chase, physics).position.clone()
  assert.ok(previous.distanceTo(title.position) < .0001)
  let lastLens = 48
  for (let i = 0; i < 22; i++) {
    const frame = entry.move(.05, chase, physics)
    assert.ok(frame.position.distanceTo(previous) < .22)
    assert.ok(frame.fov >= lastLens)
    lastLens = frame.fov
    previous = frame.position.clone()
  }
  assert.equal(entry.active, false)
  assert.ok(entry.camera.position.distanceTo(chase.position) < .0001)
  assert.ok(entry.camera.quaternion.angleTo(chase.quaternion) < .0001)
  assert.equal(entry.camera.fov, chase.fov)
  physics.world.free()
})

test('the continuous prologue clears the landscape and settles exactly on the playable south pass', () => {
  const physics = new Physics()
  try {
    const chase = new ChaseCamera()
    chase.update(0, openingFeet, 0, { yaw: 0, pitch: TUNE.camera.pitch, firstPerson: false }, physics, 0)
    const director = new CutsceneDirector(storyboard(chase.camera), () => {})
    const dt = 1 / 60
    director.advance(0, false)
    const previous = director.camera.position.clone()
    let finished = false
    for (let i = 0; i <= 14.5 / dt; i++) {
      const frame = director.advance(dt, false)
      const { position } = director.camera
      assert.equal(frame.shot, 0)
      assert.ok(position.distanceTo(previous) < .36, 'unbroken dolly')
      assert.ok(position.y > height(position.x, position.z) + 1.5, 'lens clears the ground')
      previous.copy(position)
      finished = frame.done
    }
    assert.ok(finished)
    assert.ok(previous.distanceTo(chase.camera.position) < .0001)
    assert.ok(director.camera.quaternion.angleTo(chase.camera.quaternion) < .0001)
    assert.equal(director.camera.fov, chase.camera.fov)
  } finally {
    physics.world.free()
  }
})

test('the visible stone hull blocks the lens and frees an embedded camera anchor', () => {
  const physics = new Physics()
  const y = height(1, 1)
  physics.cameraHull(
    [0.5, 1.5].flatMap((x) =>
      [y, y + 2].flatMap((yy) =>
        [0.5, 1.5].map((z): [number, number, number] => [x, yy, z]),
      ),
    ),
  )
  physics.world.step()
  const eye = new Vector3(1, y + 1, 4)
  const direction = new Vector3(0, 0, -1)
  const travel = physics.cameraDistance(eye, direction, 6)
  assert.ok(travel > 2.2 && travel < 2.32)
  assert.equal(physics.cast(eye, direction, 6), 6)
  assert.ok(physics.freeSpawn(1, 1))

  const embedded = new Vector3(1, y + 1, 1.23)
  assert.ok(physics.clearCameraAnchor(embedded, 0.22))
  assert.ok(embedded.z > 1.72)
  physics.world.free()
})

test('the camera retracts inside the old distance floor and eases out after turning clear', () => {
  const physics = new Physics()
  const camera = new ChaseCamera()
  const feet = new Vector3(0, 8, 0)
  const chest = feet.clone().add(new Vector3(0, 1.23, 0))
  const input = { yaw: 0, pitch: 0, firstPerson: false }
  camera.resize(3840, 1080)
  camera.fov = 90
  physics.block(0, chest.y, 0.63, 2, 2, 0.1)
  physics.world.step()

  const tick = () => camera.update(1 / 60, feet, 0, input, physics, 0)
  tick()
  const close = camera.camera.position.distanceTo(chest)
  assert.ok(close > 0 && close < 0.21)

  input.yaw = Math.PI
  tick()
  const first = camera.camera.position.distanceTo(chest)
  assert.ok(first > close && first < 1)
  for (let i = 0; i < 48; i++) tick()
  assert.ok(camera.camera.position.distanceTo(chest) > 5.25)
  physics.world.free()
})

test('orbit, zoom and vertical follow settle consistently at 30 and 120 Hz', () => {
  const physics = new Physics()
  function move(hz: number) {
    const camera = new ChaseCamera()
    const feet = new Vector3(0, 8, 0)
    const input = { yaw: 0, pitch: 0, firstPerson: false }
    const tick = () => camera.update(1 / hz, feet, 0, input, physics, 0)
    tick()
    const start = camera.camera.position.y
    feet.y += 0.25
    tick()
    const rise = camera.camera.position.y - start
    assert.ok(rise > 0 && rise < 0.11)
    camera.reset()
    feet.y -= 0.25
    tick()
    input.yaw = 0.11
    input.pitch = 0.06
    camera.distance = 6.4
    feet.y += 0.25
    for (let i = 0; i < hz / 5; i++) tick()
    return camera.camera.position.clone()
  }
  assert.ok(move(30).distanceTo(move(120)) < 0.01)
  physics.world.free()
})

test('switching to eye height and back retains heading and respects nearby cover', () => {
  const physics = new Physics()
  const camera = new ChaseCamera()
  const feet = new Vector3(0, 8, 0)
  const input = { yaw: 0, pitch: TUNE.camera.pitch as number, firstPerson: false }
  physics.block(0, 10, 2.6, 2, 3, 0.25)
  physics.world.step()

  const tick = () => {
    camera.update(1 / 60, feet, 0, input, physics, 0)
    const check = camera.camera.position.clone()
    assert.ok(physics.clearCameraAnchor(check, 0.22))
    assert.ok(check.distanceTo(camera.camera.position) < 0.001)
  }
  tick()
  const rear = camera.camera.position.clone()
  const heading = camera.camera.getWorldDirection(new Vector3())

  input.firstPerson = true
  input.pitch -= TUNE.camera.framingTilt
  tick()
  assert.equal(camera.eyeView, false)
  assert.ok(camera.camera.position.distanceTo(rear) < 0.3)
  for (let i = 0; i < 40; i++) tick()
  assert.equal(camera.eyeView, true)
  const eye = feet.clone()
  eye.y += TUNE.camera.firstPerson.eyeHeight
  assert.ok(camera.camera.position.distanceTo(eye) < 0.005)
  assert.ok(camera.camera.getWorldDirection(new Vector3()).angleTo(heading) < 1e-6)

  input.firstPerson = false
  input.pitch += TUNE.camera.framingTilt
  for (let i = 0; i < 40; i++) tick()
  assert.equal(camera.eyeView, false)
  assert.ok(camera.camera.position.distanceTo(rear) < 0.06)
  physics.world.free()
})

test('the eye retreats from a nearby blade without moving through rear cover', () => {
  const physics = new Physics()
  const camera = new ChaseCamera()
  const feet = new Vector3(0, 8, 0)
  const input = { yaw: 0, pitch: 0, firstPerson: true }
  physics.crowd.push({ pos: new Vector3(0.06, 8, -0.5), spec: { r: 0.4, h: 1.9 }, state: 'chase' })
  const tick = () => camera.update(1 / 60, feet, 0, input, physics, 0)
  tick()
  assert.ok(camera.camera.position.z > 0.4)

  physics.block(0, 9.62, 0.54, 1, 1, 0.13)
  physics.world.step()
  tick()
  assert.ok(camera.camera.position.z > 0.08 && camera.camera.position.z < 0.27)
  const lens = camera.camera.position.clone()
  assert.ok(physics.clearCameraAnchor(lens, 0.22))
  assert.ok(lens.distanceTo(camera.camera.position) < 0.001)

  physics.crowd[0].state = 'dead'
  for (let i = 0; i < 55; i++) tick()
  assert.ok(camera.camera.position.z < 0.009)
  physics.world.free()
})

test('only a covering enemy fades and its original material is restored', () => {
  const visibility = new EnemyVisibility()
  const geometry = new BoxGeometry()
  const original = new MeshStandardMaterial()
  const make = (x: number, z: number) => {
    const root = new Group()
    root.position.set(x, 0, z)
    const mesh = new Mesh(geometry, original)
    root.add(mesh)
    return { enemy: { rig: { root }, spec: { r: 0.4, h: 1.85 } } as Enemy, mesh }
  }
  const covering = make(0.1, 2.6), side = make(0.9, 2.6)
  const enemies = [covering.enemy, side.enemy]
  const feet = new Vector3()
  visibility.apply(enemies, new Vector3(0, 1.8, 5.5), feet, 0, 0.25)
  assert.ok(covering.mesh.material.opacity < 0.25)
  assert.equal(covering.mesh.material.alphaHash, true)
  assert.equal(side.mesh.material, original)
  visibility.restore()
  assert.equal(covering.mesh.material, original)
  assert.equal(original.opacity, 1)

  visibility.apply(enemies, new Vector3(0, 1.62, 2.7), feet, 1, 0.25)
  assert.ok(covering.mesh.material.opacity < 0.12)
  assert.notEqual(side.mesh.material.opacity, covering.mesh.material.opacity)
  visibility.restore()
  geometry.dispose()
  original.dispose()
})

test('blade impulse mirrors across the lens, draws the boom in and releases cleanly', () => {
  const physics = new Physics()
  const feet = new Vector3(0, 8, 0)
  const input = { yaw: 0, pitch: .1, firstPerson: false }
  const camera = new ChaseCamera()
  const heading = new Vector3(1, 0, 0)
  const scene = { drawn: true, target: null, hitShake: 0, hitLens: 0 }
  const tick = () => camera.update(1 / 120, feet, 0, input, physics, 0, heading, scene)
  for (let i = 0; i < 200; i++) tick()
  const baseZ = camera.camera.position.z
  const baseFov = camera.camera.fov
  scene.hitShake = .67
  scene.hitLens = -4.4
  tick()
  const roll = camera.camera.rotation.z
  assert.ok(roll > .005 && roll < .015)
  assert.ok(camera.camera.position.z < baseZ - .12)
  assert.ok(camera.camera.fov < baseFov - 4.2)
  heading.negate()
  tick()
  assert.equal(camera.camera.rotation.z, -roll)
  scene.hitShake = scene.hitLens = 0
  tick()
  assert.equal(camera.camera.rotation.z, 0)
  assert.ok(Math.abs(camera.camera.position.z - baseZ) < .001)
  physics.world.free()
})
