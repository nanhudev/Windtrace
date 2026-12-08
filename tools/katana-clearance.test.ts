import assert from 'node:assert/strict'
import test from 'node:test'
import { Box3, Line3, Matrix4, Mesh, SkinnedMesh, Triangle, Vector3, type BufferGeometry } from 'three'
import { loadActors, Rig } from '../src/actors/rig'
import { IAI_STAGE, TUNE } from '../src/core/config'

// Conservative short boxes enclosing the authored mune, shinogi and cutting edge.
function bladeSections(geometry: BufferGeometry) {
  geometry.computeBoundingBox()
  const limits = geometry.boundingBox!
  const heel = limits.min.z, step = (limits.max.z - heel) / 8
  const sections = Array.from({ length: 8 }, () => new Box3())
  const point = new Vector3(), triangle = new Box3()
  const index = geometry.getIndex()!, position = geometry.getAttribute('position')
  for (let i = 0; i < index.count; i += 3) {
    triangle.makeEmpty()
    for (let k = 0; k < 3; k++)
      triangle.expandByPoint(point.fromBufferAttribute(position, index.getX(i + k)))
    for (let n = 0; n < sections.length; n++)
      if (triangle.min.z <= heel + (n + 1) * step && triangle.max.z >= heel + n * step)
        sections[n].union(triangle)
  }
  sections.forEach((box, n) => { box.min.z = heel + n * step; box.max.z = heel + (n + 1) * step })
  return sections
}

test('the exposed edge clears the skinned hands, sleeves and hood during draw, return and hammer binds', async () => {
  await loadActors()
  const rig = new Rig('traveler'), p = new Vector3()
  try {
    rig.scabbard!.setGround(() => 0)
    const { Weapon, Sheath, TravelerBody: body, ChippedSteel: steel } = rig.nodes
    assert.ok(body instanceof SkinnedMesh && steel instanceof Mesh)
    const cells = bladeSections(steel.geometry), global = steel.geometry.boundingBox!
    const vertex = Array.from({ length: body.geometry.attributes.position.count }, () => new Vector3())
    const index = body.geometry.getIndex()!, h = TUNE.step
    const inverse = new Matrix4(), relative = new Matrix4(), mouth = new Vector3()
    const slab = new Box3(), tri = new Triangle()
    const paths = [
      ['manual', 0], ['attack', 0], ['guard', 0], ['sheath', 0], ['flourish', 0],
      ['manual', .46], ['guard', .46], ['attack', .54], ['attack', .68], ['attack', .91], ['roof', 0], ['flank', 0],
    ] as const
    for (const [action, interruption] of paths) {
      rig.resetAction()
      rig.carry.reset()
      for (let i = 0; i < 30; i++) rig.update(h, p, 0, 0, true, 0)
      const guarding = action === 'roof' || action === 'flank'
      const hammer = action === 'flank'
        ? new Line3(new Vector3(.468, 1.415, .42), new Vector3(1.057, .295, -1.272))
        : new Line3(new Vector3(.342, 1.993, .096), new Vector3(.339, 2.644, -1.914))
      hammer.start.multiplyScalar(rig.root.scale.x)
      hammer.end.multiplyScalar(rig.root.scale.x)
      if (guarding) {
        rig.carry.draw('manual')
        for (let i = 0; i < 80; i++) rig.update(h, p, 0, 0, true, 0, 'guard', 1)
        rig.trackGuard(hammer.start, hammer.end)
      } else if (interruption || action === 'sheath' || action === 'flourish') {
        rig.carry.draw('manual')
        for (let i = 0; i < 80; i++) rig.update(h, p, 0, 0, true, 0)
        rig.carry.sheath(true, action === 'flourish')
        for (let i = 0; i < Math.ceil(interruption * TUNE.carry.sheath / h); i++)
          rig.update(h, p, 0, 0, true, 0)
      }
      if (!guarding && action !== 'sheath' && action !== 'flourish') rig.carry.draw(action)
      const pose = action === 'attack' ? 'cut' : action === 'guard' || guarding ? 'guard' : 'idle'
      const ticks = guarding ? 55 : Math.ceil(rig.carry.duration / h)
      for (let tick = 0; tick < ticks; tick++) {
        if (guarding && tick === 29) {
          rig.meetGuard(hammer.start, hammer.end)
          assert.ok(new Line3(rig.base, rig.tip).distanceSqToLine3(hammer) < .001 ** 2)
          rig.motion.deflect()
          rig.trackGuard()
        }
        const phase = guarding ? 1 : tick * h / (pose === 'guard' ? TUNE.combat.guardRaise : TUNE.combat.iai.duration)
        rig.update(h, p, 0, 0, true, 0, pose, Math.min(1, phase), IAI_STAGE)
        inverse.copy(Weapon.matrixWorld).invert()
        const visibleEnd = Weapon.parent === Sheath
          ? mouth.copy(rig.scabbard!.mouth).applyMatrix4(inverse).z : global.max.z
        if (visibleEnd <= global.min.z) continue
        relative.multiplyMatrices(inverse, body.matrixWorld)
        body.skeleton.update()
        for (let j = 0; j < vertex.length; j++)
          body.getVertexPosition(j, vertex[j]).applyMatrix4(relative)
        for (let j = 0; j < index.count; j += 3) {
          const a = vertex[index.getX(j)], b = vertex[index.getX(j + 1)], c = vertex[index.getX(j + 2)]
          if (Math.max(a.z, b.z, c.z) < global.min.z || Math.min(a.z, b.z, c.z) > visibleEnd ||
              Math.min(a.y, b.y, c.y) > global.max.y || Math.max(a.y, b.y, c.y) < global.min.y ||
              Math.min(a.x, b.x, c.x) > global.max.x || Math.max(a.x, b.x, c.x) < global.min.x) continue
          tri.set(a, b, c)
          for (const cell of cells) {
            if (cell.min.z > visibleEnd) break
            slab.copy(cell)
            slab.max.z = Math.min(cell.max.z, visibleEnd)
            assert.ok(!slab.intersectsTriangle(tri), action + ' after ' + interruption + ' crosses the body at tick ' + tick)
          }
        }
      }
    }
  } finally {
    rig.dispose()
  }
})
