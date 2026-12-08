import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Mesh, Texture, Vector3, type Object3D } from 'three'
import { buildTravelerWeapon } from '../src/actors/weapon-model'
import { Spring, SwordMotion, strikeTravel } from '../src/actors/sword-motion'
import { BladeTrails } from '../src/render/blade-trails'
import { IAI_STAGE, WIND_SLASH_STAGE, TUNE } from '../src/core/config'

test('each strike loads, accelerates through contact, overshoots and returns', () => {
  for (let stage = 0; stage <= IAI_STAGE; stage++) {
    const clip = stage === IAI_STAGE ? TUNE.combat.iai : stage === WIND_SLASH_STAGE ? TUNE.combat.windSlash : stage === 3 ? TUNE.combat.counter : TUNE.combat.attacks[stage]
    const sample = Array.from({ length: 101 }, (_, i) =>
      strikeTravel(stage, i / 100),
    )
    const speed = sample.slice(1).map((p, i) => p - sample[i])
    const fastest = speed.indexOf(Math.max(...speed)) / 100
    assert.ok(fastest > clip.open && fastest < clip.close)
    assert.ok(Math.min(...sample) < -0.015)
    assert.ok(Math.max(...sample) > 1.035 && sample[100] < 1)
    const peak = sample.indexOf(Math.max(...sample)) / 100
    assert.ok(peak > fastest && peak <= 0.72)
    if (stage < 3) {
      assert.ok(fastest >= 0.25 && fastest <= 0.40)
      assert.ok(peak > 0.40 && peak < 0.65)
    }
  }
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
  assert.ok(geo.drawRange.count >= 24)
  const end=geo.drawRange.count-6
  assert.deepEqual(new Vector3().fromBufferAttribute(pos, 0), a)
  assert.deepEqual(new Vector3().fromBufferAttribute(pos, 1), b)
  assert.deepEqual(new Vector3().fromBufferAttribute(pos, end+2), d)
  assert.deepEqual(new Vector3().fromBufferAttribute(pos, end+5), c)
  trails.update(0)
  assert.equal(trails.mesh.visible, true)
  trails.update(0.29)
  assert.equal(trails.mesh.visible, false)
  trails.clear()
  assert.equal(geo.drawRange.count, 0)
})

function mountNodes() {
  const file = readFileSync(new URL('../public/assets/traveler.glb', import.meta.url))
  const jsonLength = file.readUInt32LE(12)
  return JSON.parse(file.toString('utf8', 20, 20 + jsonLength)).nodes
}

function partVertices(root: Object3D, name: string) {
  const part = root.getObjectByName(name)
  assert.ok(part instanceof Mesh)
  const positions = part.geometry.attributes.position
  return Array.from({ length: positions.count }, (_, i) => new Vector3().fromBufferAttribute(positions, i))
}

test('procedural traveler blade and collar clear the fitted bore along the full axial slide', () => {
  const mounts = mountNodes()
  const node = (name: string) => mounts.find((n: { name: string }) => n.name === name)
  const tip = node('BladeTip').translation
  const texture = new Texture()
  const maps = { base: texture, normal: texture, orm: texture }
  const weapon = buildTravelerWeapon(tip[2], maps, maps)
  const shell = partVertices(weapon.saya, 'SayaLiner')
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
  assert.equal(node('Weapon').mesh, undefined)
  assert.equal(node('Sheath').mesh, undefined)
  assert.deepEqual(node('BladeBase').translation, [0, 0, 0.16])
  assert.deepEqual(tip, [0.064, 0, 1.7])
  assert.deepEqual(node('Mouth').translation, [0, 0.104, 0])
  const steel = [
    ...partVertices(weapon.katana, 'ChippedSteel'),
    ...partVertices(weapon.katana, 'CollarAndPommel').filter(p => p.z > 0),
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

test('a new socket curves the preceding ribbon without moving its endpoints', () => {
  const ribbon = new BladeTrails()
  const point = (x:number,y:number) => {
    ribbon.add(new Vector3(x,y,0),new Vector3(x,y,1),5,4)
    ribbon.update(1/120)
  }
  point(0,0)
  point(1,0)
  const count = ribbon.mesh.geometry.drawRange.count
  point(1.2, .8)
  const pos = ribbon.mesh.geometry.getAttribute('position')
  const ys = Array.from({length:count},(_,i)=>pos.getY(i))
  assert.ok(Math.min(...ys)<-.005)
  assert.ok(Math.abs(pos.getX(count-1)-1)<1e-6)
  assert.ok(Math.abs(pos.getY(count-1))<1e-6)
})
