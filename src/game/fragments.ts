import RAPIER from '@dimforge/rapier3d-compat'
import * as T from 'three'
import { TUNE, clamp } from '../core/config'
import { corpseContacts, type Physics } from '../core/physics'
import { ActorBatch } from '../render/actor-batch'
import { bakeBody, type BodyPart, type ContactPlane } from './cut-geometry'
const dynamics = TUNE.debris
const vector = () => new T.Vector3()
const targetRot = new T.Quaternion()
const upright = new T.Quaternion()
const fixed =
  RAPIER.QueryFilterFlags.ONLY_FIXED | RAPIER.QueryFilterFlags.EXCLUDE_SENSORS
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
type Segment = {
  mesh: T.Mesh
  body: RAPIER.RigidBody
  prev: T.Vector3
  rot: T.Quaternion
  bone: T.Object3D
  center: T.Vector3
}
type Piece = {
  root: T.Group
  display?: CutDisplay
  mesh: T.Mesh
  body: RAPIER.RigidBody
  segments: Segment[]
  age: number
  quiet: number
  dissolve?: { materials: T.Material[]; edge: { value: number } }
}
type CutDisplay = {
  root: T.Group
  batch: ActorBatch
  live: number
}
function jointProfile(name: string): [T.Vector3, number, number] {
  const side = name.endsWith('L') ? 1 : -1
  if (/^(Shin|Knee)/.test(name)) return [new T.Vector3(1, 0, 0), -0.22, 1.33]
  if (name.startsWith('Fore')) return [new T.Vector3(1, 0, 0), -1.1, 0.32]
  if (name.startsWith('Arm')) return [new T.Vector3(1, 0, side * 0.6), -0.82, 0.85]
  if (/^(Thigh|Leg)/.test(name)) return [new T.Vector3(1, 0, side * 0.24), -0.86, 0.94]
  if (name === 'Tail') return [new T.Vector3(1, 0.6, 0), -0.7, 0.7]
  return [new T.Vector3(1, 0, 0.25), -0.45, 0.52]
}
function colliders(part: BodyPart, density: number) {
  const shapes: RAPIER.ColliderDesc[] = []
  for (const [name, points] of part.hulls) {
    const desc = hull(points)
    if (desc) {
      const accessory = /^(Cape|Scarf|Sheath|Weapon)$/.test(name)
      shapes.push(desc.setDensity(accessory ? density * 0.14 : density))
    }
  }
  return shapes
}
function lengthSquared({ x, y, z }: RAPIER.Vector) {
  return x * x + y * y + z * z
}
export class Fragments {
  pieces: Piece[] = []
  private looseWeapons: Piece[] = []
  private displays = new Set<CutDisplay>()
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
    private scene: T.Object3D,
    private physics: Physics,
  ) {}
  sever(
    root: T.Object3D,
    cut: ContactPlane,
    velocity: T.Vector3,
    heavy: boolean,
    force = 5,
  ) {
    const stamp = performance.now()
    const halves = bakeBody(root, cut)
    const caps = halves[0].reduce((sum, part) => sum + part.capTriangles, 0)
    if (!caps || halves.some((parts) => !parts.length)) {
      for (const parts of halves) for (const part of parts) part.geometry.dispose()
      return false
    }
    const pair = halves.map((parts, side) =>
      this.spawn(parts, heavy, cut, side === 0 ? 1 : -1),
    )
    const masses = pair.map((p) =>
      p.segments.reduce((sum, segment) => sum + segment.body.mass(), 0),
    )
    const strength = clamp(force / 5, 0.6, 1.6)
    const relativeSpeed =
      (heavy ? dynamics.armorSeparation : dynamics.separation) * (0.78 + 0.22 * strength)
    const launch = this.launchVelocity(velocity, cut.direction, strength, heavy)
    for (const [i, piece] of pair.entries()) {
      const sign = i === 0 ? 1 : -1
      // Equal-and-opposite separation impulse, shared by the joints on each side.
      const separation = relativeSpeed * masses[1 - i] / (masses[0] + masses[1])
      const away = cut.normal.clone().multiplyScalar(separation * sign)
      const start = launch.clone().add(away)
      this.launch(piece, start, cut.point, away.addScaledVector(cut.direction, 0.54 * strength))
    }
    this.joinDisplay(pair)
    this.last = {
      point: cut.point.toArray(),
      normal: cut.normal.toArray(),
      direction: cut.direction.toArray(),
      millis: performance.now() - stamp,
      caps,
      shapes: pair.map((p) =>
        p.segments.reduce((sum, s) => sum + s.body.numColliders(), 0),
      ),
      bodies: pair.map((p) => p.body.handle),
    }
    return true
  }
  collapse(
    root: T.Object3D,
    hit: ContactPlane,
    velocity: T.Vector3,
    heavy: boolean,
    force: number,
  ) {
    const [parts] = bakeBody(root, null)
    if (!parts.length) return
    const piece = this.spawn(parts, heavy)
    const start = this.launchVelocity(velocity, hit.direction, clamp(force / 5, 0.6, 1.6), heavy)
    this.launch(piece, start, hit.point, hit.direction)
    this.joinDisplay([piece])
  }
  dissolveFrom(first: number, color: number, ground?: number, dropped = false) {
    const source = dropped ? this.looseWeapons : this.pieces
    for (const piece of source.slice(first)) {
      const edge = { value: (ground ?? piece.body.translation().y) - .65 }
      const clones = new Map<T.Material, T.Material>()
      const material = (base: T.Material) => {
        let clone = clones.get(base)
        if (!clone) {
          clone = base.clone()
          const tint = new T.Color(color)
          clone.onBeforeCompile = shader => {
            shader.uniforms.erodeEdge = edge
            shader.uniforms.erodeTint = { value: tint }
            shader.vertexShader = 'varying vec3 erodePoint;\n' + shader.vertexShader.replace(
              '#include <project_vertex>',
              '#include <project_vertex>\nerodePoint = (modelMatrix * vec4(transformed,1.)).xyz;',
            )
            shader.fragmentShader = 'varying vec3 erodePoint; uniform float erodeEdge; uniform vec3 erodeTint;\n' +
              shader.fragmentShader.replace('#include <opaque_fragment>', `
                vec3 cell = floor(erodePoint * vec3(23.,33.,29.));
                float grain = fract(sin(dot(cell,vec3(73.23,21.71,11.09)))*43758.5453);
                float edge = erodePoint.y - erodeEdge + .43 * (grain - .5);
                if (edge < 0.) discard;
                outgoingLight += erodeTint * (1. - smoothstep(0.,.18,edge)) * (1.1 + grain);
                #include <opaque_fragment>`)
          }
          clone.customProgramCacheKey = () => 'wind-erode'
          clones.set(base, clone)
        }
        return clone
      }
      for (const { mesh } of piece.segments)
        mesh.traverse((child) => {
          if (child instanceof T.Mesh)
            child.material = Array.isArray(child.material) ? child.material.map(material) : material(child.material)
        })
      piece.dissolve = { materials: [...clones.values()], edge }
    }
  }
  dropWeapon(weapon: T.Object3D, velocity: T.Vector3, direction: T.Vector3) {
    if (!weapon.visible) return
    const [parts] = bakeBody(weapon, null, false)
    if (!parts.length) return
    const piece = this.spawn(parts, false, undefined, 1, this.looseWeapons)
    const momentum = velocity.clone().clampLength(0, 2.3).addScaledVector(direction, 1.15)
    this.launch(piece, momentum, weapon.getWorldPosition(vector()), direction)
    weapon.visible = false
    this.joinDisplay([piece])
  }
  private launchVelocity(
    velocity: T.Vector3,
    direction: T.Vector3,
    strength: number,
    heavy: boolean,
  ) {
    return velocity
      .clone()
      .clampLength(0, 3)
      .multiplyScalar(dynamics.motionCarry)
      .addScaledVector(
        direction,
        dynamics.bladeSpeed * (0.65 + 0.35 * strength) * (heavy ? 0.68 : 1),
      )
  }
  private launch(piece: Piece, velocity: T.Vector3, point: T.Vector3, strike: T.Vector3) {
    for (const { body } of piece.segments) body.setLinvel(velocity, true)
    const arm = vector().copy(point).sub(piece.body.worldCom()).clampLength(0, 0.48)
    piece.body.applyTorqueImpulse(arm.cross(strike).multiplyScalar(piece.body.mass() * 0.53), true)
    piece.body.setAngvel(vector().copy(piece.body.angvel()).clampLength(0, 7), true)
  }
  private spawn(parts: BodyPart[], heavy: boolean, cut?: ContactPlane, side = 1, storage = this.pieces): Piece {
    const world = this.physics.world
    const root = new T.Group()
    const sections = parts.map((part) => {
      const mesh = new T.Mesh(part.geometry, part.materials)
      mesh.receiveShadow = true
      const shapes = colliders(part, heavy ? dynamics.armorDensity : dynamics.density)
      return { part, mesh, shapes }
    })
    const solid = sections.filter((section) => section.shapes.length)
    if (!solid.length) {
      const section = sections.reduce((a, b) =>
        a.part.geometry.boundingSphere!.radius >= b.part.geometry.boundingSphere!.radius ? a : b,
      )
      section.part.geometry.computeBoundingBox()
      const size = section.part.geometry.boundingBox!.getSize(vector()).multiplyScalar(0.5)
      section.shapes.push(
        RAPIER.ColliderDesc.cuboid(
          Math.max(0.009, size.x),
          Math.max(0.009, size.y),
          Math.max(0.009, size.z),
        ).setDensity(dynamics.density),
      )
      solid.push(section)
    }
    const shift = cut ? cut.normal.clone().multiplyScalar(0.012 * side) : vector()
    // Move the whole half together out of spawn overlaps. Independent
    // depenetration here would start the joints already pulled apart.
    for (let i = 0; i < 4; i++) {
      let distance = -0.012
      const correction = vector()
      for (const { part, shapes } of solid) {
        const position = part.center.clone().add(shift)
        for (const { shape } of shapes)
          world.intersectionsWithShape(
            position,
            upright,
            shape,
            (obstacle) => {
              const contact = obstacle.contactShape(shape, position, upright, 0)
              if (contact && contact.distance < distance) {
                distance = contact.distance
                correction.copy(contact.normal1)
              }
              return true
            },
            fixed,
            corpseContacts,
          )
      }
      if (!correction.lengthSq()) break
      shift.addScaledVector(correction, Math.min(0.35, -distance + 0.012))
    }
    const segments = solid.map(({ part, mesh, shapes }) => {
      const pos = part.center.clone().add(shift)
      const body = world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(pos.x, pos.y, pos.z)
          .setGravityScale(dynamics.gravity / TUNE.move.gravity)
          .setLinearDamping(dynamics.linearDamping)
          .setAngularDamping(dynamics.angularDamping)
          .setAdditionalMass(heavy ? 0.7 : 0.4)
          .setAdditionalSolverIterations(5)
          .setCcdEnabled(true),
      )
      for (const desc of shapes)
        world.createCollider(
          desc
            .setFriction(dynamics.friction)
            .setRestitution(dynamics.bounce)
            .setContactSkin(0.007)
            .setCollisionGroups(corpseContacts),
          body,
        )
      mesh.position.copy(pos)
      root.add(mesh)
      return {
        mesh,
        body,
        prev: pos,
        rot: new T.Quaternion(),
        bone: part.bone,
        center: part.center,
      }
    })
    const byBone = new Map(segments.map((segment) => [segment.bone, segment]))
    const parent = (bone: T.Object3D) => {
      for (let node = bone.parent; node; node = node.parent) {
        const segment = byBone.get(node)
        if (segment) return segment
      }
    }
    const main = segments.reduce((a, b) => a.body.mass() >= b.body.mass() ? a : b)
    let anchor = main
    for (let ancestor = parent(anchor.bone); ancestor; ancestor = parent(ancestor.bone))
      anchor = ancestor
    for (const segment of segments) {
      if (segment === anchor) continue
      const link = parent(segment.bone) ?? anchor
      const pivot = segment.bone.getWorldPosition(vector())
      if (cut) {
        const distance = vector().subVectors(pivot, cut.point).dot(cut.normal) * side
        if (distance < 0) pivot.addScaledVector(cut.normal, -distance * side)
      }
      const [axis, low, high] = jointProfile(segment.bone.name)
      axis.applyQuaternion(segment.bone.getWorldQuaternion(new T.Quaternion())).normalize()
      const joint = world.createImpulseJoint(
        RAPIER.JointData.revolute(pivot.clone().sub(link.center), pivot.sub(segment.center), axis),
        link.body,
        segment.body,
        true,
      ) as RAPIER.RevoluteImpulseJoint
      joint.setLimits(low, high)
      joint.setContactsEnabled(false)
    }
    for (const { part, mesh } of sections) {
      if (byBone.has(part.bone)) continue
      const carrier = parent(part.bone) ?? main
      mesh.position.copy(part.center).sub(carrier.center)
      carrier.mesh.add(mesh)
    }
    const piece: Piece = { root, mesh: main.mesh, body: main.body, segments, age: 0, quiet: 0 }
    storage.push(piece)
    return piece
  }
  private joinDisplay(pieces: Piece[]) {
    const root = new T.Group()
    root.name = 'CutBodySource'
    for (const piece of pieces) root.add(piece.root)
    const display = { root, batch: new ActorBatch(root, root, true), live: pieces.length }
    for (const piece of pieces) piece.display = display
    this.displays.add(display)
    this.scene.add(root)
  }
  beforeStep() {
    for (const piece of [...this.pieces, ...this.looseWeapons])
      for (const segment of piece.segments) {
        segment.prev.copy(segment.body.translation())
        segment.rot.copy(segment.body.rotation())
      }
  }
  step(dt: number) {
    this.advance(this.pieces, dt)
    this.advance(this.looseWeapons, dt)
  }
  private advance(pieces: Piece[], dt: number) {
    for (let i = pieces.length - 1; i >= 0; i--) {
      const p = pieces[i]
      p.age += dt
      if (p.dissolve && p.age > .65) p.dissolve.edge.value += 2.03 * dt
      const resting =
        p.age > 0.85 &&
        p.segments.every(({ body }) =>
          lengthSquared(body.linvel()) < 0.13 ** 2 && lengthSquared(body.angvel()) < 0.22 ** 2,
        )
      p.quiet = resting ? p.quiet + dt : 0
      if (p.quiet > 0.35)
        for (const { body } of p.segments) if (!body.isSleeping()) body.sleep()
      if (
        p.age > dynamics.lifetime ||
        (p.dissolve && p.age > 2.35) ||
        (p.age > dynamics.sleepRetention && p.segments.every(({ body }) => body.isSleeping()))
      )
        this.remove(pieces, i)
    }
  }
  render(alpha: number) {
    for (const piece of [...this.pieces, ...this.looseWeapons]) {
      for (const { mesh, body, prev, rot } of piece.segments) {
        mesh.position.lerpVectors(prev, body.translation() as T.Vector3, alpha)
        mesh.quaternion.copy(rot).slerp(targetRot.copy(body.rotation()), alpha)
      }
    }
    for (const { batch } of this.displays) batch.sync()
  }
  private remove(pieces: Piece[], i: number) {
    const p = pieces[i]
    for (const material of p.dissolve?.materials ?? []) material.dispose()
    p.root.visible = false
    for (const { body, mesh } of p.segments) {
      this.physics.world.removeRigidBody(body)
      mesh.traverse((obj) => {
        if (obj instanceof T.Mesh) obj.geometry.dispose()
      })
    }
    const display = p.display
    if (display && --display.live === 0) {
      display.batch.dispose()
      display.root.removeFromParent()
      this.displays.delete(display)
    }
    pieces.splice(i, 1)
  }
  clear() {
    for (const pieces of [this.pieces, this.looseWeapons])
      while (pieces.length) this.remove(pieces, pieces.length - 1)
    this.last = null
  }
}
