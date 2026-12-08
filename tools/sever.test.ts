import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Scene,
  SkinnedMesh,
  Vector3,
} from 'three'
import { buildEnemy } from '../src/actors/enemy-models'
import { initPhysics, Physics } from '../src/core/physics'
import {
  bakeBody,
  bisect,
  findCut,
  type ContactPlane,
  type Sweep,
} from '../src/game/cut-geometry'
import { Fragments } from '../src/game/fragments'
import { height } from '../src/world/terrain'
import { TUNE } from '../src/core/config'

const exterior = new MeshStandardMaterial({ color: 0x637f70 })
const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z)
const quad = (y: number, tilt: number): Sweep => ({
  a0: v(-1, y - tilt, -1),
  b0: v(-1, y - tilt, 1),
  a1: v(1, y + tilt, -1),
  b1: v(1, y + tilt, 1),
})
function triangleGround(x: number, z: number) {
  const { extent, segments } = TUNE.map,
    cell = (2 * extent) / segments
  const gx = (x + extent) / cell,
    gz = (z + extent) / cell
  const tx = gx - Math.floor(gx),
    tz = gz - Math.floor(gz),
    x0 = x - tx * cell,
    z0 = z - tz * cell
  const h10 = height(x0 + cell, z0),
    h01 = height(x0, z0 + cell)
  if (tx + tz <= 1) return (1 - tx - tz) * height(x0, z0) + tx * h10 + tz * h01
  return (
    (tx + tz - 1) * height(x0 + cell, z0 + cell) +
    (1 - tz) * h10 +
    (1 - tx) * h01
  )
}
function actor() {
  const root = new Group(),
    part = new Group()
  root.position.set(4, 1.2, -3)
  root.rotation.y = 0.61
  part.rotation.z = 0.12
  part.add(new Mesh(new BoxGeometry(0.84, 1.32, 0.6, 1, 2, 1), exterior))
  part.name = 'Chest'
  root.add(part)
  root.updateWorldMatrix(true, true)
  return root
}
const worldSweep = (root: Group, s: Sweep) =>
  Object.fromEntries(
    Object.entries(s).map(([name, p]) => [name, root.localToWorld(p.clone())]),
  ) as Sweep
function capArea(
  half: ReturnType<typeof bisect>[number],
  cut: ContactPlane,
  sign: number,
) {
  const attr = half.geometry.attributes,
    p = attr.position
  assert.equal(p.count, attr.normal.count)
  assert.equal(p.count, attr.uv.count)
  let area = 0
  for (let i = 0; i < p.count; i++)
    assert.ok(
      sign *
        v()
          .fromBufferAttribute(p, i)
          .add(half.center)
          .sub(cut.point)
          .dot(cut.normal) >
        -1e-5,
    )
  for (const group of half.geometry.groups) {
    if (half.materials[group.materialIndex!] === exterior) continue
    for (let i = group.start; i < group.start + group.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map((j) =>
        v()
          .fromBufferAttribute(p, i + j)
          .add(half.center),
      )
      for (const q of [a, b, c])
        assert.ok(Math.abs(q.clone().sub(cut.point).dot(cut.normal)) < 1e-5)
      const cross = b.sub(a).cross(c.sub(a))
      assert.ok(cross.dot(cut.normal) * sign < 0)
      area += cross.length() / 2
    }
  }
  return area
}
test('Posed mesh intersection uses the finite blade sweep and its actual angle', () => {
  const root = actor()
  const chosen = []
  for (const slope of [-0.54, 0.37]) {
    const sweep = worldSweep(root, quad(0.04, slope)),
      hit = findCut(root, sweep, root.position)
    assert.ok(hit)
    const expected = sweep.b0
      .clone()
      .sub(sweep.a0)
      .cross(sweep.b1.clone().sub(sweep.a0))
      .normalize()
    assert.ok(hit.normal.dot(expected) > 0.99999)
    assert.ok(Math.abs(hit.point.clone().sub(sweep.a0).dot(expected)) < 1e-5)
    assert.ok(
      hit.direction.dot(sweep.b1.clone().sub(sweep.b0).normalize()) > 0.9999,
    )
    const halves = bisect(root, hit)
    assert.equal(halves.length, 2)
    assert.ok(halves[0].capTriangles > 0)
    const area = capArea(halves[0], hit, 1)
    assert.ok(area > 0.3)
    assert.ok(Math.abs(area - capArea(halves[1], hit, -1)) < 1e-5)
    chosen.push(hit.normal)
  }
  assert.ok(chosen[0].dot(chosen[1]) < 0.8)
  const miss = quad(0, 0.3)
  for (const p of Object.values(miss)) p.z += 3.4
  assert.equal(findCut(root, worldSweep(root, miss), root.position), null)
  const stopped = quad(0, 0.1)
  stopped.a1.copy(stopped.a0)
  stopped.b1.copy(stopped.b0)
  assert.equal(findCut(root, worldSweep(root, stopped), root.position), null)
})
test('Cut caps close existing edge rings and preserve separate material islands', () => {
  const root = new Group()
  for (const x of [-0.65, 0.65]) {
    const shell = new Mesh(new BoxGeometry(0.4, 1, 0.3, 1, 2, 1), exterior)
    shell.position.x = x
    root.add(shell)
  }
  const hit: ContactPlane = {
    point: v(),
    normal: v(0, 1, 0),
    direction: v(1, 0, 0),
  }
  const halves = bisect(root, hit)
  for (const [i, half] of halves.entries())
    assert.ok(Math.abs(capArea(half, hit, i === 0 ? 1 : -1) - 0.24) < 1e-5)
})
test('A fast kinematic lunge during slow motion cannot launch newly split parts', async () => {
  await initPhysics()
  const physics = new Physics(),
    effects = new Fragments(new Scene(), physics),
    root = actor()
  const foot = height(0, 5)
  root.position.set(0, foot + 1.02, 4.3)
  try {
    const cut = findCut(root, worldSweep(root, quad(0, 0.31)), root.position)!
    assert.ok(cut && effects.sever(root, cut, v(0, 0, -0.7), false))
    const start = effects.pieces.map((p) => v().copy(p.body.translation()))
    for (let i = 0; i < 54; i++) {
      physics.body.setNextKinematicTranslation({
        x: 0,
        y: foot + 0.86,
        z: 5 - i * 0.048,
      })
      physics.world.timestep = TUNE.step * 0.27
      effects.beforeStep()
      physics.world.step()
      effects.step(physics.world.timestep)
      for (const [j, p] of effects.pieces.entries()) {
        assert.ok(v().copy(p.body.linvel()).length() < 4.7)
        assert.ok(start[j].distanceTo(p.body.translation() as Vector3) < 0.7)
      }
    }
  } finally {
    effects.clear()
    physics.world.free()
  }
})
test('Two CCD fragments carry momentum, tumble and come to rest on a slope and a raised step', async (t) => {
  await initPhysics()
  const phys = new Physics(),
    scene = new Scene(),
    effects = new Fragments(scene, phys)
  const baseline = phys.world.bodies.len()
  try {
    for (const step of [false, true]) {
      const x = step ? 53 : -24,
        z = step ? 39 : -22
      const support = height(x, z) + (step ? 1.45 : 0)
      if (step) phys.block(x, support - 0.38, z, 6, 0.38, 6)
      const root = actor()
      root.position.set(x, support + 1.96, z)
      const cut = findCut(
        root,
        worldSweep(root, quad(0.04, 0.34)),
        root.position,
      )!
      assert.ok(cut)
      assert.ok(effects.sever(root, cut, v(0.35, 0, 0.2), false))
      assert.equal(effects.pieces.length, 2)
      const [a, b] = effects.pieces.map((p) => p.body)
      assert.notEqual(a.handle, b.handle)
      assert.ok(
        a.isDynamic() && b.isDynamic() && a.isCcdEnabled() && b.isCcdEnabled(),
      )
      const rel = v().copy(a.linvel()).sub(b.linvel())
      assert.ok(rel.dot(cut.normal) > 2.25)
      assert.ok(
        v().copy(a.angvel()).length() + v().copy(b.angvel()).length() > 0.02,
      )
      let worstPenetration = 0,
        minRestGap = 99,
        maxGap = 0
      const quat = new Quaternion(),
        point = v(),
        origin = v()
      const minGaps = [Infinity, Infinity]
      for (let i = 0; i < 460; i++) {
        effects.beforeStep()
        phys.world.timestep = TUNE.step
        phys.world.step()
        effects.step(TUNE.step)
        effects.render(1)
        maxGap = Math.max(
          maxGap,
          v()
            .copy(a.translation())
            .distanceTo(b.translation() as Vector3),
        )
        for (const [side, p] of effects.pieces.entries()) {
          let bottom = Infinity
          const points = p.mesh.geometry.attributes.position
          quat.copy(p.body.rotation())
          origin.copy(p.body.translation())
          for (let j = 0; j < points.count; j++) {
            point
              .fromBufferAttribute(points, j)
              .applyQuaternion(quat)
              .add(origin)
            const gap =
              point.y - (step ? support : triangleGround(point.x, point.z))
            bottom = Math.min(gap, bottom)
          }
          worstPenetration = Math.max(worstPenetration, -bottom)
          if (i > 435) minGaps[side] = Math.min(minGaps[side], bottom)
        }
      }
      minRestGap = Math.max(...minGaps)
      const speed = Math.max(
        v().copy(a.linvel()).length(),
        v().copy(b.linvel()).length(),
      )
      t.diagnostic(
        JSON.stringify({
          surface: step ? 'step' : 'slope',
          maxGap,
          worstPenetration,
          minRestGap,
          speed,
        }),
      )
      assert.ok(
        maxGap > 0.45 &&
          worstPenetration < 0.05 &&
          minRestGap < 0.05 &&
          speed < 0.18,
      )
      for (let i = 0; i < 370; i++) {
        effects.beforeStep()
        phys.world.step()
        effects.step(TUNE.step)
      }
      assert.equal(phys.world.bodies.len(), baseline)
      assert.equal(scene.children.length, 0)
    }
  } finally {
    effects.clear()
    phys.world.free()
  }
})

test('Severed limbs flex, keep their joint anchors and settle against a visible stone hull', async (t) => {
  await initPhysics()
  const physics = new Physics(), scene = new Scene()
  const fragments = new Fragments(scene, physics), root = new Group()
  const x = 19, z = 14, floor = height(x, z) + 1.1, wall = x + 0.85
  const add = (parent: Group, name: string, joint: Vector3, size: Vector3, offset = v()) => {
    const node = new Group()
    node.position.copy(joint)
    node.name = name
    const mesh = new Mesh(new BoxGeometry(size.x, size.y, size.z), exterior)
    mesh.position.copy(offset)
    node.add(mesh)
    parent.add(node)
    return node
  }
  physics.block(x, floor - 0.3, z, 4, 0.3, 4)
  physics.cameraHull([wall, wall + 0.4].flatMap((xx) =>
    [floor, floor + 2.2].flatMap((y) => [z - 3, z + 3].map((zz) => [xx, y, zz] as const)),
  ))
  physics.world.step()
  root.position.set(x, floor - 0.025, z)
  const hips = add(root, 'Pelvis', v(0, 0.72), v(0.4, 0.22, 0.32))
  const chest = add(hips, 'Chest', v(0, 0.09), v(0.46, 0.54, 0.33), v(0, 0.22))
  for (const [suffix, sign] of [['R', -1], ['L', 1]] as const) {
    const leg = add(hips, 'Thigh' + suffix, v(0.13 * sign, -0.08), v(0.17, 0.34, 0.18), v(0, -0.14))
    add(leg, 'Shin' + suffix, v(0, -0.3), v(0.15, 0.37, 0.16), v(0, -0.16))
    const arm = add(chest, 'Arm' + suffix, v(0.27 * sign, 0.39), v(0.15, 0.28, 0.18), v(0, -0.1))
    add(arm, 'Fore' + suffix, v(0, -0.24), v(0.14, 0.28, 0.15), v(0, -0.12))
  }
  const cut = {
    point: v(x, floor + 0.85, z),
    normal: v(-0.21, 1, 0).normalize(),
    direction: v(1, 0.21, 0).normalize(),
  }
  const baseline = physics.world.bodies.len(), local = v()
  try {
    assert.ok(fragments.sever(root, cut, v(1, 0, 0), false, 7))
    const segments = fragments.pieces.flatMap((p) => p.segments)
    assert.ok(segments.length >= 9)
    assert.equal(physics.world.impulseJoints.len(), segments.length - 2)
    let stretch = 0, flex = 0, penetration = 0, hitStone = false
    for (let frame = 0; frame < 445; frame++) {
      fragments.beforeStep()
      physics.world.step()
      fragments.step(TUNE.step)
      fragments.render(1)
      physics.world.impulseJoints.forEach((joint) => {
        const a = joint.body1(), b = joint.body2()
        const qa = new Quaternion().copy(a.rotation()), qb = new Quaternion().copy(b.rotation())
        const pa = v().copy(joint.anchor1()).applyQuaternion(qa).add(a.translation() as Vector3)
        const pb = v().copy(joint.anchor2()).applyQuaternion(qb).add(b.translation() as Vector3)
        stretch = Math.max(stretch, pa.distanceTo(pb))
        flex = Math.max(flex, qa.angleTo(qb))
      })
      for (const { body, mesh } of segments) {
        const vertices = mesh.geometry.attributes.position
        for (let j = 0; j < vertices.count; j++) {
          local.fromBufferAttribute(vertices, j).applyQuaternion(mesh.quaternion).add(mesh.position)
          penetration = Math.max(penetration, floor - local.y, local.x - wall)
        }
        for (let j = 0; j < body.numColliders(); j++)
          physics.world.contactPairsWith(body.collider(j), (other) => {
            if (other.collisionGroups() === 0x00080002) hitStone = true
          })
      }
    }
    const speed = Math.max(...segments.map(({ body }) => v().copy(body.linvel()).length()))
    t.diagnostic(JSON.stringify({ stretch, flex, penetration, speed, hitStone }))
    assert.ok(hitStone && flex > 0.45)
    assert.ok(stretch < 0.045 && penetration < 0.06 && speed < 0.13)
    fragments.clear()
    assert.equal(physics.world.bodies.len(), baseline)
    assert.equal(physics.world.impulseJoints.len(), 0)
    assert.equal(scene.children.length, 0)
  } finally {
    fragments.clear()
    physics.world.free()
  }
})

test('Sculpted enemy skins are closed across joints and sever in their current pose', () => {
  for (const kind of ['roamer', 'guardian', 'duelist', 'beast', 'wisp'] as const) {
    const foe = buildEnemy(kind)
    foe.position.set(5,2,-6)
    foe.rotation.y = .7
    foe.scale.setScalar(1.22)
    const body = foe.getObjectByName('SculptedBody')!
    assert.ok(body instanceof SkinnedMesh)
    const edges = new Map<string, number>()
    const index = body.geometry.index!
    for (let i = 0; i < index.count; i += 3)
      for (let j = 0; j < 3; j++) {
        const a = index.getX(i+j), b = index.getX(i+(j+1)%3)
        const edge = Math.min(a,b) + '/' + Math.max(a,b)
        edges.set(edge, (edges.get(edge) ?? 0) + 1)
      }
    assert.ok([...edges.values()].every(count => count === 2), kind)
    assert.equal(body.geometry.attributes.position.count - edges.size + index.count/3, 2, kind)

    const chest = foe.getObjectByName('Chest')!
    chest.position.x += .82
    chest.rotation.z = .25
    const x = .87, centerY = kind === 'beast' ? .87 : 1.28
    const sweep = quad(centerY,.05)
    for (const point of Object.values(sweep)) point.x = x + .15*point.x
    const strike = findCut(foe,worldSweep(foe,sweep),foe.localToWorld(v(x,centerY)))
    assert.ok(strike, kind)
    const halves = bakeBody(foe, strike)
    for (const parts of halves) {
      assert.ok(parts.some(part => part.capTriangles > 0), kind)
      for (const part of parts) part.geometry.dispose()
    }
  }
})
