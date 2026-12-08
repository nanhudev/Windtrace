import RAPIER from '@dimforge/rapier3d-compat'
import * as T from 'three'
import { TUNE } from '../core/config'
import type { Physics } from '../core/physics'
import { bisect, type ContactPlane } from './cut-geometry'
const dynamics = TUNE.debris
const vector = () => new T.Vector3()
const targetRot = new T.Quaternion()
const dirs = Array.from({ length: 38 }, (_, i) => {
  const y = 1 - ((i + 0.5) * 2) / 38,
    r = Math.sqrt(1 - y * y),
    a = i * 2.399963
  return new T.Vector3(r * Math.cos(a), y, r * Math.sin(a))
})
function hull(points: number[]) {
  const unique = new Map<string, T.Vector3>()
  for (let i = 0; i < points.length; i += 3) {
    const x = points[i],
      y = points[i + 1],
      z = points[i + 2],
      key =
        Math.round(x * 1000) +
        ',' +
        Math.round(y * 1000) +
        ',' +
        Math.round(z * 1000)
    if (!unique.has(key)) unique.set(key, new T.Vector3(x, y, z))
  }
  let pts = [...unique.values()]
  if (pts.length < 4) return null
  const bounds = new T.Box3().setFromPoints(pts),
    sz = bounds.getSize(vector())
  if (sz.lengthSq() < 0.0025) return null
  if (pts.length > 80) {
    const chosen = new Set<T.Vector3>()
    for (const dir of dirs) {
      let best = pts[0],
        score = -Infinity
      for (const p of pts) {
        const dot = p.dot(dir)
        if (dot > score) {
          best = p
          score = dot
        }
      }
      chosen.add(best)
    }
    pts = [...chosen]
  }
  const a = pts[0],
    b = pts.reduce((b, p) =>
      p.distanceToSquared(a) > b.distanceToSquared(a) ? p : b,
    ),
    axis = vector().subVectors(b, a)
  const tmp = vector()
  let max = 0,
    c = a
  for (const p of pts) {
    const d = tmp.subVectors(p, a).cross(axis).lengthSq()
    if (d > max) {
      max = d
      c = p
    }
  }
  const normal = tmp.subVectors(c, a).cross(axis).normalize()
  if (
    max < 1e-9 ||
    !pts.some((p) => Math.abs(normal.dot(p) - normal.dot(a)) > 0.004)
  )
    return null
  return RAPIER.ColliderDesc.convexHull(
    new Float32Array(pts.flatMap((p) => [p.x, p.y, p.z])),
  )
}
type Piece = {
  mesh: T.Mesh
  body: RAPIER.RigidBody
  prev: T.Vector3
  rot: T.Quaternion
  age: number
}
export class Fragments {
  pieces: Piece[] = []
  last: {
    point: number[]
    normal: number[]
    direction: number[]
    millis: number
    caps: number
    shapes: number[]
    bodies: number[]
  } | null = null
  constructor(
    private scene: T.Scene,
    private physics: Physics,
  ) {}
  sever(
    root: T.Object3D,
    cut: ContactPlane,
    velocity: T.Vector3,
    heavy: boolean,
  ) {
    const stamp = performance.now()
    const halves = bisect(root, cut)
    if (halves.length !== 2) return false
    const pair: Piece[] = [],
      shapes: number[] = []
    for (const [side, half] of halves.entries()) {
      const sign = side === 0 ? 1 : -1,
        pos = half.center.clone().addScaledVector(cut.normal, 0.008 * sign)
      const body = this.physics.world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(pos.x, pos.y, pos.z)
          .setGravityScale(dynamics.gravity / TUNE.move.gravity)
          .setLinearDamping(dynamics.linearDamping)
          .setAngularDamping(dynamics.angularDamping)
          .setCcdEnabled(true)
          .setCanSleep(true),
      )
      for (const points of half.hulls.values()) {
        const desc = hull(points)
        if (desc)
          this.physics.world.createCollider(
            desc
              .setDensity(heavy ? dynamics.armorDensity : dynamics.density)
              .setFriction(dynamics.friction)
              .setRestitution(dynamics.bounce)
              .setCollisionGroups(0x00020003),
            body,
          )
      }
      if (!body.numColliders()) {
        half.geometry.computeBoundingBox()
        const size = half.geometry
          .boundingBox!.getSize(vector())
          .multiplyScalar(0.5)
        this.physics.world.createCollider(
          RAPIER.ColliderDesc.cuboid(
            Math.max(0.009, size.x),
            Math.max(0.009, size.y),
            Math.max(0.009, size.z),
          )
            .setDensity(58)
            .setRestitution(0.1)
            .setFriction(0.72)
            .setCollisionGroups(0x00020003),
          body,
        )
      }
      const mesh = new T.Mesh(half.geometry, half.materials)
      mesh.castShadow = mesh.receiveShadow = true
      mesh.position.copy(pos)
      this.scene.add(mesh)
      const start = velocity
        .clone()
        .clampLength(0, 3)
        .multiplyScalar(dynamics.motionCarry)
        .addScaledVector(cut.direction, dynamics.bladeSpeed)
      body.setLinvel(start, true)
      const piece = { mesh, body, prev: pos, rot: new T.Quaternion(), age: 0 }
      this.pieces.push(piece)
      pair.push(piece)
      shapes.push(body.numColliders())
    }
    const m0 = pair[0].body.mass(),
      m1 = pair[1].body.mass()
    const impulse =
      ((heavy ? dynamics.armorSeparation : dynamics.separation) * m0 * m1) /
      Math.max(0.001, m0 + m1)
    for (const [i, p] of pair.entries()) {
      const sign = i === 0 ? 1 : -1
      const strike = cut.normal.clone().multiplyScalar(sign * impulse)
      const application = vector().copy(p.body.worldCom()).lerp(cut.point, 0.53)
      p.body.applyImpulseAtPoint(strike, application, true)
    }
    this.last = {
      point: cut.point.toArray(),
      normal: cut.normal.toArray(),
      direction: cut.direction.toArray(),
      millis: performance.now() - stamp,
      caps: halves[0].capTriangles,
      shapes,
      bodies: pair.map((p) => p.body.handle),
    }
    return true
  }
  beforeStep() {
    for (const p of this.pieces) {
      p.prev.copy(p.body.translation())
      p.rot.copy(p.body.rotation())
    }
  }
  step(dt: number) {
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const p = this.pieces[i]
      p.age += dt
      if (
        p.age > dynamics.lifetime ||
        (p.age > dynamics.sleepRetention && p.body.isSleeping())
      )
        this.remove(i)
    }
  }
  render(alpha: number) {
    for (const p of this.pieces) {
      p.mesh.position.lerpVectors(
        p.prev,
        p.body.translation() as T.Vector3,
        alpha,
      )
      p.mesh.quaternion
        .copy(p.rot)
        .slerp(targetRot.copy(p.body.rotation()), alpha)
    }
  }
  private remove(i: number) {
    const p = this.pieces[i]
    this.physics.world.removeRigidBody(p.body)
    p.mesh.removeFromParent()
    p.mesh.geometry.dispose()
    this.pieces.splice(i, 1)
  }
  clear() {
    while (this.pieces.length) this.remove(this.pieces.length - 1)
    this.last = null
  }
}
