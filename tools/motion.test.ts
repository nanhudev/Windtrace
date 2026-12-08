import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Vector3 } from 'three'
import { Spring, SwordMotion, strikePose, strikeTravel } from '../src/actors/sword-motion'
import { BladeTrails } from '../src/render/blade-trails'
import { TUNE, WIND_SLASH_STAGE } from '../src/core/config'

test('each strike loads, accelerates through contact, overshoots and returns', () => {
  const clips = [...TUNE.combat.attacks, TUNE.combat.counter, TUNE.combat.windSlash]
  for (const [stage, clip] of clips.entries()) {
    const sample = Array.from({ length: 101 }, (_, i) =>
      strikeTravel(stage, i / 100),
    )
    const speed = sample.slice(1).map((p, i) => p - sample[i])
    const fastest = speed.indexOf(Math.max(...speed)) / 100
    assert.ok(fastest > clip.open && fastest < clip.close)
    assert.ok(Math.min(...sample) < -0.015)
    assert.ok(Math.max(...sample) > 1.035 && sample[100] < 1)
    assert.ok(sample.indexOf(Math.max(...sample)) >= clip.close * 100 - 1)
  }
})

test('wind slash crosses the body from above the shoulder to below the hip', () => {
  const stage = WIND_SLASH_STAGE
  const high = strikePose(stage, strikeTravel(stage, TUNE.combat.windSlash.open))
  const low = strikePose(stage, strikeTravel(stage, TUNE.combat.windSlash.close))
  assert.ok(high.a < -1 && high.elevation > 0.8)
  assert.ok(low.a > 1 && low.elevation < -0.85)
})

test('recoil conserves velocity through hitstop and settles consistently across frame rates', () => {
  function recoil(hz: number) {
    const joint = new Spring(30, 0.65)
    joint.velocity = 8
    joint.step(0, 0)
    assert.equal(joint.velocity, 8)
    for (let i = 0; i < hz / 3; i++) joint.step(0, 1 / hz)
    return joint.value
  }
  assert.ok(Math.abs(recoil(30) - recoil(120)) < 1e-10)
  const m = new SwordMotion()
  for (let i = 0; i < 40; i++) m.step(1, i / 40, 2, 0, 0, 1 / 120)
  m.contact(1)
  m.step(-1, 0, 0, 0, 0, 1 / 120)
  assert.ok(Math.abs(m.wrist.value) > 0.02 && Math.abs(m.shoulder.value) > 0.1)
  for (let i = 0; i < 120; i++) m.step(-1, 0, 0, 0, 0, 1 / 120)
  assert.ok(
    Math.abs(m.cloth.value) < 0.0001 &&
      Math.abs(m.wrist.value) < 0.0001 &&
      m.reach < 0.0001,
  )
})

test('interleaved blade and echo trails use their own physical sockets and expire after hitstop', () => {
  const trails = new BladeTrails()
  const a = new Vector3(0, 0, 0),
    b = new Vector3(0, 0, 1)
  const c = new Vector3(1, 0, 0),
    d = new Vector3(1, 0, 1)
  const other = new Vector3(10, 0, 0)
  trails.add(a, b, 2, 0)
  trails.add(other, other.clone().add(b), 3, 3)
  trails.update(1 / 120)
  trails.add(c, d, 2, 0)
  const geo = trails.mesh.geometry,
    pos = geo.attributes.position
  assert.equal(geo.drawRange.count, 6)
  assert.deepEqual(new Vector3().fromBufferAttribute(pos, 0), a)
  assert.deepEqual(new Vector3().fromBufferAttribute(pos, 1), b)
  assert.deepEqual(new Vector3().fromBufferAttribute(pos, 2), d)
  assert.deepEqual(new Vector3().fromBufferAttribute(pos, 5), c)
  trails.update(0)
  assert.equal(trails.mesh.visible, true)
  trails.update(0.29)
  assert.equal(trails.mesh.visible, false)
  trails.clear()
  assert.equal(geo.drawRange.count, 0)
})

function weaponAsset(name: string) {
  const file = readFileSync(new URL('../public/assets/' + name + '.glb', import.meta.url))
  const jsonLength = file.readUInt32LE(12)
  const model = JSON.parse(file.toString('utf8', 20, 20 + jsonLength))
  const binary = 28 + jsonLength
  function vertices(name: string) {
    const node = model.nodes.find((n: { name: string }) => n.name === name)
    const part = model.meshes[node.mesh].primitives[0]
    const accessor = model.accessors[part.attributes.POSITION],
      view = model.bufferViews[accessor.bufferView]
    return Array.from({ length: accessor.count }, (_, i) => {
      const o =
        binary +
        (view.byteOffset ?? 0) +
        (accessor.byteOffset ?? 0) +
        i * (view.byteStride ?? 12)
      return new Vector3(
        file.readFloatLE(o),
        file.readFloatLE(o + 4),
        file.readFloatLE(o + 8),
      )
    })
  }
  return { model, vertices }
}

test('separate traveler blade and collar clear the fitted bore along the full axial slide', () => {
  const character = weaponAsset('traveler')
  const sword = weaponAsset('traveler-katana')
  const saya = weaponAsset('traveler-saya')
  const shell = saya.vertices('SayaLiner')
  const rings = [...new Set(shell.map((p) => p.y))]
    .sort((a, b) => a - b)
    .map((y) => {
      const points = shell.filter((p) => p.y === y)
      const xs = points.map((p) => p.x)
      const cx = (Math.max(...xs) + Math.min(...xs)) / 2
      const right = points.filter((p) => Math.abs(p.z) < 1e-5 && p.x > cx + 1e-5)
      const front = points.filter((p) => Math.abs(p.x - cx) < 1e-5 && p.z > 1e-5)
      return { y, cx, rx: Math.min(...right.map(p => p.x - cx)), rz: Math.min(...front.map(p => p.z)) }
    })
  const sides = 24
  const axes = Array.from({ length: sides }, (_, k) => {
    const angle = ((2 * k + 1) * Math.PI) / sides
    return [Math.cos(angle), Math.sin(angle)]
  })
  const apothem = Math.cos(Math.PI / sides)
  const node = (name: string) => character.model.nodes.find((n: { name: string }) => n.name === name)
  assert.equal(node('Weapon').mesh, undefined)
  assert.equal(node('Sheath').mesh, undefined)
  assert.deepEqual(node('BladeBase').translation, [0, 0, 0.16])
  const tip = node('BladeTip').translation
  assert.deepEqual(tip, [0.064, 0, 1.7])
  assert.deepEqual(node('Mouth').translation, [0, 0.104, 0])
  const steel = [
    ...sword.vertices('ChippedSteel'),
    ...sword.vertices('CollarAndPommel').filter(p => p.z > 0),
  ]
  assert.ok(Math.abs(Math.max(...steel.map((v) => v.z)) - tip[2]) < 1e-6)
  let tightest = 0
  for (const v of steel) {
    for (let step = 0; step <= 120; step++) {
      const y = 0.104 + 0.129 - v.z + ((tip[2] - 0.129 + 0.065) * step) / 120
      if (y > rings.at(-1)!.y + 1e-7) continue
      assert.ok(y > rings[0].y)
      const j = rings.findIndex(p => p.y + 1e-7 >= y)
      const a = rings[j - 1], b = rings[j]
      const t = (y - a.y) / (b.y - a.y)
      const lerp = (x: number, z: number) => x + (z - x) * t
      const x = (v.x - lerp(a.cx, b.cx)) / lerp(a.rx, b.rx)
      const z = v.y / lerp(a.rz, b.rz)
      for (const [nx, nz] of axes)
        tightest = Math.max(tightest, (x * nx + z * nz) / apothem)
    }
  }
  assert.ok(tightest < 1, 'Blade crosses bore by a factor of ' + tightest)
})
