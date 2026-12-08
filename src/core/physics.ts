import RAPIER from '@dimforge/rapier3d-compat'
import { Vector3 } from 'three'
import { boundaryNormal, boundaryWind, groundGrid, groundSurface } from '../world/terrain'
import { spawnSite } from '../world/chapter'
import { TUNE, clamp, approach, deltaAngle } from './config'
import type { MotionInput, Traversal } from '../maps/types'
export async function initPhysics() {
  await RAPIER.init()
}
const solid = RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
  scenery = RAPIER.QueryFilterFlags.ONLY_FIXED
const actorContacts = 0x00040001
const enemyGroundOffsets = [[0,0],[1,0],[-1,0],[0,1],[0,-1]]
// A JS predicate that calls parent().isDynamic() re-enters Rapier while its
// controller holds the body set. Keep body filtering inside the native query.
const characterSolids = solid | RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC
const down = { x: 0, y: -1, z: 0 }
// Group 1 is the traversable world. Group 8 adds the visible scenery hulls.
export const corpseContacts = 0x00020009
type TerrainSource = {
  world: RAPIER.World
  height(x: number, z: number): number
  spawn: readonly [x: number, y: number, z: number]
  size: number
  movement?(input: MotionInput): Readonly<Traversal>
}

export class Physics {
  readonly world: RAPIER.World
  private readonly character: RAPIER.KinematicCharacterController
  readonly extent: number
  readonly height: typeof groundSurface
  private readonly rimWind: typeof boundaryWind
  private readonly sampleTraversal?: TerrainSource['movement']
  private readonly wish = new Vector3()
  private traversalTime = 0
  traversal?: Readonly<Traversal>
  private cameraBall = new RAPIER.Ball(0.21)
  private spawnBall = new RAPIER.Ball(0.62)
  private enemyGroundSample = new Vector3()
  private enemyGroundNormal = new Vector3()
  private enemyBall = new RAPIER.Ball(0.3)
  private terrain?: RAPIER.Collider
  private upright = { x: 0, y: 0, z: 0, w: 1 }
  crowd: { pos: Vector3; spec: { r: number; h: number }; state: string }[] = []
  body: RAPIER.RigidBody
  collider: RAPIER.Collider
  pos = new Vector3()
  previous = new Vector3()
  vel = new Vector3()
  private push = new Vector3()
  facing = Math.PI
  grounded = true
  coyote = 0
  buffered = 0
  land = 0
  constructor(source?: TerrainSource) {
    this.world = source?.world ?? new RAPIER.World({ x: 0, y: -TUNE.move.gravity, z: 0 })
    this.character = this.world.createCharacterController(0.018)
    this.extent = source ? source.size / 2 : TUNE.map.extent
    this.height = source?.height ?? groundSurface
    this.sampleTraversal = source?.movement
    this.rimWind = source ? (x, z) => Math.max(
      clamp((Math.abs(x) - source.size / 2 + 8) / 6, 0, 1),
      clamp((Math.abs(z) - source.size / 2 + 8) / 6, 0, 1),
    ) : boundaryWind
    this.world.timestep = TUNE.step
    if (!source) {
      const g = groundGrid()
      this.terrain = this.world.createCollider(RAPIER.ColliderDesc.trimesh(g.p, g.ix))
    }
    this.body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased(),
    )
    this.collider = this.world.createCollider(
      // The kinematic controller moves on the responsive actor clock during slow motion.
      // Keep it out of the debris solver so it cannot impart unbounded momentum.
      RAPIER.ColliderDesc.capsule(0.53, 0.33).setCollisionGroups(actorContacts),
      this.body,
    )
    this.character.enableAutostep(0.32, 0.23, true)
    this.character.enableSnapToGround(0.33)
    this.character.setMaxSlopeClimbAngle(0.85)
    this.character.setMinSlopeSlideAngle(0.98)
    if (source) this.reset(source.spawn[0], source.spawn[2], source.spawn[1])
    else this.reset(spawnSite.x, spawnSite.z)
  }
  reset(x: number, z: number, hint?: number) {
    let y = this.height(x, z)
    if (hint !== undefined) {
      this.world.step()
      const origin = Math.max(y, hint) + .65
      const ground = this.world.castRay(new RAPIER.Ray({ x, y: origin, z }, down), 3.4, true, scenery | solid)
      if (ground) y = origin - ground.timeOfImpact
    }
    this.pos.set(x, y + 0.04, z)
    this.previous.copy(this.pos)
    this.vel.set(0, 0, 0)
    this.push.set(0, 0, 0)
    this.grounded = true
    this.coyote = 0.095
    this.buffered = 0
    this.land = 0
    this.traversalTime = 0
    this.traversal = undefined
    this.facing = Math.PI
    const t = { x, y: this.pos.y + 0.88, z }
    this.body.setTranslation(t, true)
    this.body.setNextKinematicTranslation(t)
    this.world.timestep = TUNE.step
    this.world.step()
  }
  rock(x: number, z: number, r: number, h: number, y = this.height(x, z)) {
    this.world.createCollider(
      RAPIER.ColliderDesc.cylinder(h / 2, r).setTranslation(x, y + h / 2, z),
    )
  }
  block(
    x: number,
    y: number,
    z: number,
    hx: number,
    hy: number,
    hz: number,
    yaw = 0,
  ) {
    return this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, hy, hz)
        .setTranslation(x, y, z)
        .setRotation({
          x: 0,
          y: Math.sin(yaw / 2),
          z: 0,
          w: Math.cos(yaw / 2),
        }),
    )
  }
  cameraHull(points: ReadonlyArray<readonly [number, number, number]>) {
    const hull = RAPIER.ColliderDesc.convexHull(new Float32Array(points.flat()))
    // The camera and corpses use the silhouette. Living actors use the coarse colliders.
    if (hull)
      this.world.createCollider(hull.setCollisionGroups(0x00080002))
  }
  repel(from: Vector3, speed: number) {
    this.push.set(this.pos.x - from.x, 0, this.pos.z - from.z)
    if (this.push.lengthSq() < 1e-5)
      this.push.set(-Math.sin(this.facing), 0, -Math.cos(this.facing))
    this.push.normalize().multiplyScalar(speed)
  }
  tick(
    dt: number,
    dx: number,
    dz: number,
    jump: boolean,
    speed: number,
    drive: number,
    turn: number,
    worldDt = dt,
  ) {
    this.previous.copy(this.pos)
    this.land = Math.max(0, this.land - dt)
    this.buffered = jump ? TUNE.move.buffer : Math.max(0, this.buffered - dt)
    this.coyote = this.grounded
      ? TUNE.move.coyote
      : Math.max(0, this.coyote - dt)
    const hasInput = dx * dx + dz * dz > 0.015,
      acc = this.grounded
        ? hasInput
          ? TUNE.move.groundAccel
          : TUNE.move.brake
        : TUNE.move.airAccel
    if (this.sampleTraversal) {
      this.traversalTime += worldDt
      this.wish.set(dx, 0, dz)
      this.traversal = this.sampleTraversal({
        pos: this.pos, velocity: this.vel, wish: this.wish, grounded: this.grounded,
        sprint: speed >= TUNE.move.speed, time: this.traversalTime,
      })
    }
    const traversal = this.traversal
    const limit = speed * (traversal?.speed ?? 1)
    const tx = dx * limit,
      tz = dz * limit,
      ax = tx - this.vel.x,
      az = tz - this.vel.z,
      mag = Math.hypot(ax, az),
      factor = Math.min(1, (acc * dt * (traversal?.traction ?? 1)) / (mag || 1))
    this.vel.x += ax * factor + (traversal?.pushX ?? 0) * dt
    this.vel.z += az * factor + (traversal?.pushZ ?? 0) * dt
    if (hasInput)
      this.facing += clamp(
        deltaAngle(this.facing, Math.atan2(dx, dz)),
        -turn * dt,
        turn * dt,
      )
    if (this.buffered > 0 && this.coyote > 0) {
      this.vel.y = TUNE.move.jump
      this.buffered = this.coyote = 0
      this.grounded = false
    } else
      this.vel.y = this.grounded
        ? -0.9
        : approach(this.vel.y, -40, TUNE.move.gravity * dt)
    let mx = (this.vel.x + this.push.x + Math.sin(this.facing) * drive) * dt,
      mz = (this.vel.z + this.push.z + Math.cos(this.facing) * drive) * dt
    this.push.multiplyScalar(Math.exp(-8.4 * dt))
    for (const other of this.crowd) {
      if (
        other.state === 'dead' ||
        this.pos.y > other.pos.y + other.spec.h - 0.18 ||
        other.pos.y > this.pos.y + 1.6
      )
        continue
      const x = this.pos.x - other.pos.x,
        z = this.pos.z - other.pos.z,
        clear = 0.3 + other.spec.r,
        l = Math.hypot(x + mx, z + mz)
      if (l >= clear || l < 0.001) continue
      const correct = Math.min(clear - l, dt * 6)
      mx += ((x + mx) / l) * correct
      mz += ((z + mz) / l) * correct
    }
    const rimWind = this.rimWind(this.pos.x, this.pos.z)
    if (rimWind > 0) {
      if (this.terrain) boundaryNormal(this.pos.x, this.pos.z, this.wish)
      else this.wish.set(this.pos.x, 0, this.pos.z).normalize()
      const { x, z } = this.wish
      const away = Math.max(0,mx*x+mz*z)
      const returnStep = rimWind * (away + 2.75*dt*rimWind)
      mx -= x*returnStep
      mz -= z*returnStep
    }
    this.character.computeColliderMovement(
      this.collider,
      { x: mx, y: this.vel.y * dt, z: mz },
      characterSolids,
      actorContacts,
    )
    const d = this.character.computedMovement(),
      t = this.body.translation()
    const ng = this.character.computedGrounded() && this.vel.y <= 0
    if (ng && !this.grounded) this.land = 0.16
    if (!ng && this.vel.y > 0 && d.y < 0.0001) this.vel.y = 0
    this.grounded = ng
    this.body.setNextKinematicTranslation({
      x: t.x + d.x,
      y: t.y + d.y,
      z: t.z + d.z,
    })
    this.world.timestep = worldDt
    this.world.step()
    const b = this.body.translation()
    this.pos.set(b.x, b.y - 0.86, b.z)
  }
  cast(from: Vector3, dir: Vector3, length: number) {
    const hit = this.world.castRay(
      new RAPIER.Ray(from, dir),
      length,
      true,
      characterSolids,
      actorContacts,
      this.collider,
      this.body,
    )
    return hit ? hit.timeOfImpact : length
  }
  cameraDistance(from: Vector3, dir: Vector3, length: number, radius = 0.21) {
    this.cameraBall.radius = radius
    const hit = this.world.castShape(
      from,
      this.upright,
      dir,
      this.cameraBall,
      0.01,
      length,
      true,
      scenery,
    )
    return hit ? hit.time_of_impact : length
  }
  footGround(point: Vector3, normal: Vector3, baseY = this.pos.y) {
    const y = baseY + 0.39
    const hit = this.world.castRayAndGetNormal(
      new RAPIER.Ray({ x: point.x, y, z: point.z }, down),
      0.81,
      false,
      solid | scenery,
      actorContacts,
      this.collider,
      this.body,
    )
    if (!hit || hit.normal.y < 0.66) return false
    point.y = y - hit.timeOfImpact + 0.008
    normal.copy(hit.normal)
    return true
  }
  enemyClearance(from: Vector3, dir: Vector3, distance: number, radius: number) {
    this.enemyBall.radius = radius
    const hit = this.world.castShape(
      from, this.upright, dir, this.enemyBall, 0.012, distance, false,
      scenery | solid, corpseContacts,
    )
    return hit?.time_of_impact ?? distance
  }
  clearCameraAnchor(anchor: Vector3, radius: number) {
    this.cameraBall.radius = radius
    for (let pass = 0; pass <= 5; pass++) {
      const obstacle = this.world.intersectionWithShape(
        anchor,
        this.upright,
        this.cameraBall,
        scenery,
      )
      if (!obstacle) return true
      if (pass === 5) break
      const contact = obstacle.contactShape(
        this.cameraBall, anchor, this.upright, 0.01,
      )
      if (!contact) break
      const push = Math.max(0, -contact.distance) + 0.025
      anchor.x += contact.normal1.x * push
      anchor.y += contact.normal1.y * push
      anchor.z += contact.normal1.z * push
    }
    return false
  }
  enemySpawn(x: number, z: number, radius: number) {
    const base = this.height(x, z)
    const width = Math.max(.26, radius * .76)
    const point = this.enemyGroundSample, normal = this.enemyGroundNormal
    for (const [dx,dz] of enemyGroundOffsets) {
      point.set(x+dx*width, base, z+dz*width)
      if (!this.footGround(point, normal, base) || Math.abs(point.y-base) > .23 || normal.y < .78) return false
    }
    this.enemyBall.radius = Math.max(.3, radius*.88)
    for (const lift of [this.enemyBall.radius+.075, .85])
      if (this.world.intersectionWithShape(
        { x, y:base+lift, z }, this.upright, this.enemyBall, scenery | solid, corpseContacts,
      )) return false
    return true
  }
  freeSpawn(x: number, z: number) {
    return !this.world.intersectionWithShape(
      { x, y: this.height(x, z) + 0.8, z },
      this.upright,
      this.spawnBall,
      solid,
      actorContacts,
      this.collider,
      this.body,
    )
  }
  blocked(from: Vector3, dir: Vector3, length: number) {
    return this.cast(from, dir, length) < length - 0.02
  }

  sceneryBlocked(from: Vector3, dir: Vector3, length: number) {
    const hit = this.world.castRay(new RAPIER.Ray(from, dir), length, true, scenery | solid, undefined, this.terrain)
    return !!hit && hit.timeOfImpact < length - 0.02
  }
}
