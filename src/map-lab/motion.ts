import RAPIER from '@dimforge/rapier3d-compat'
import * as T from 'three'
import type { Traversal, WorldMapModule } from '../maps/types'
import { ordinaryMotion } from '../maps/types'

const offset = .84
const down = { x: 0, y: -1, z: 0 }
const fixed = RAPIER.QueryFilterFlags.ONLY_FIXED
const solid = fixed | RAPIER.QueryFilterFlags.EXCLUDE_SENSORS
const cameraProbe = new RAPIER.Ball(.26)
const upright = { x: 0, y: 0, z: 0, w: 1 }

export class Explorer {
  readonly position = new T.Vector3()
  readonly velocity = new T.Vector3()
  readonly previous = new T.Vector3()
  readonly orientation = new T.Vector3(0, 0, -1)
  private readonly body: RAPIER.RigidBody
  private readonly collider: RAPIER.Collider
  private readonly control: RAPIER.KinematicCharacterController
  private readonly motion = new T.Vector3()
  private coyote = 0
  private buffer = 0
  traversal: Readonly<Traversal> = ordinaryMotion
  grounded = false
  landing = 0
  constructor(private world: RAPIER.World, private map: WorldMapModule) {
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased())
    this.collider = world.createCollider(RAPIER.ColliderDesc.capsule(.50, .33), this.body)
    this.control = world.createCharacterController(.016)
    this.control.enableAutostep(.38, .20, false)
    this.control.enableSnapToGround(.32)
    this.control.setMaxSlopeClimbAngle(.80)
    this.control.setMinSlopeSlideAngle(.95)
    this.control.setSlideEnabled(true)
  }
  teleport(x: number, z: number, hint: number | undefined, facing: T.Vector3) {
    const from = Math.max(this.map.height(x, z), hint ?? -Infinity) + .65
    const ray = new RAPIER.Ray({ x, y: from, z }, down)
    // Refresh fixed-collider query data at the first mount, before testing the spawn footing.
    this.world.step()
    const hit = this.world.castRay(ray, 3.4, true, solid)
    this.position.set(x, hit ? from - hit.timeOfImpact + .043 : from - .59, z)
    this.previous.copy(this.position)
    this.velocity.set(0, 0, 0)
    this.orientation.copy(facing)
    this.coyote = .10
    this.buffer = 0
    this.grounded = true
    this.traversal = ordinaryMotion
    this.landing = 0
    const t = this.position.clone().addScaledVector(T.Object3D.DEFAULT_UP, offset)
    this.body.setTranslation(t, true)
    this.body.setNextKinematicTranslation(t)
    this.world.step()
  }
  jump() { this.buffer = .13 }
  step(dt: number, time: number, wish: T.Vector3, sprint: boolean) {
    this.previous.copy(this.position)
    this.buffer = Math.max(0, this.buffer - dt)
    this.coyote = this.grounded ? .095 : Math.max(0, this.coyote - dt)
    this.landing = Math.max(0, this.landing - dt * 5)
    const travel = this.map.movement?.({ pos: this.position, velocity: this.velocity, wish, grounded: this.grounded, sprint, time }) ?? ordinaryMotion
    this.traversal = travel
    const base = (sprint ? 8.0 : 5.4) * travel.speed
    const drag = this.grounded ? travel.wind > .2 && !travel.sheltered ? 3.2 : 11.4 * travel.traction : 2.15
    const blend = 1 - Math.exp(-drag * dt)
    this.velocity.x += (wish.x * base - this.velocity.x) * blend + travel.pushX * dt
    this.velocity.z += (wish.z * base - this.velocity.z) * blend + travel.pushZ * dt
    if (this.buffer > 0 && this.coyote > 0) {
      this.velocity.y = 8.75
      this.buffer = this.coyote = 0
      this.grounded = false
    } else {
      this.velocity.y = Math.max(-28, this.velocity.y - dt * 21)
    }
    this.motion.copy(this.velocity).multiplyScalar(dt)
    this.control.computeColliderMovement(this.collider,this.motion,solid)
    const delta = this.control.computedMovement(), onGround = this.control.computedGrounded()
    if (onGround && this.velocity.y <= 0) {
      if (!this.grounded) this.landing = Math.min(1, -this.velocity.y * .13)
      this.velocity.y = -.25
    } else if (delta.y < this.motion.y - .035 && this.velocity.y > 0) {
      this.velocity.y = 0
    }
    this.position.add(delta)
    this.grounded = onGround
    this.velocity.x = delta.x / dt
    this.velocity.z = delta.z / dt
    this.body.setNextKinematicTranslation({ x: this.position.x, y: this.position.y + offset, z: this.position.z })
    this.world.timestep = dt
    this.world.step()
    if ((wish.lengthSq() > .01 || travel.sliding) && Math.hypot(this.velocity.x, this.velocity.z) > .6) {
      this.orientation.lerp(this.motion.set(this.velocity.x, 0, this.velocity.z).normalize(), 1 - Math.exp(-13 * dt)).normalize()
    }
  }
  viewClear(p: T.Vector3) {
    return this.world.intersectionWithShape(p, upright, cameraProbe, fixed) === null
  }
  obstruct(eye: T.Vector3, to: T.Vector3) {
    this.motion.copy(to).sub(eye)
    const distance = this.motion.length()
    if (distance < .001) return 0
    this.motion.divideScalar(distance)
    const hit = this.world.castShape(eye, upright, this.motion, cameraProbe, .026, distance, true, fixed)
    if (!hit) return distance
    const clear = Math.max(0, hit.time_of_impact - .087)
    to.copy(eye).addScaledVector(this.motion, clear)
    return clear
  }
}

