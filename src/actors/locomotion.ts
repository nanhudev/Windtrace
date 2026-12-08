import { Object3D, Quaternion, Vector3 } from 'three'
import { TUNE, clamp, damp } from '../core/config'
import type { Physics } from '../core/physics'
import type { Carry } from './carry'

const up = new Vector3(0, 1, 0)
const down = new Vector3(0, -1, 0)
const xAxis = new Vector3(1, 0, 0)
const forward = new Vector3(0, 0, 1)
const ballOfFoot = new Vector3(0, -0.092, 0.132)
const tau = 2 * Math.PI
const smooth = (t: number) => t * t * (3 - 2 * t)
const mix = (a: number, b: number, t: number) => a + (b - a) * t

class Foot {
  point = new Vector3()
  plant = new Vector3()
  ground = new Vector3()
  normal = up.clone()
  orientation = new Quaternion()
  plantNormal = up.clone()
  plantFacing = forward.clone()
  release = new Vector3()
  releaseAge = 1
  inStance = false
  planted = false
  touchPending = false

  constructor(
    readonly side: number,
    readonly thigh: Object3D,
    readonly shin: Object3D,
    readonly ankle: Object3D,
  ) {}

  reset() {
    this.inStance = this.planted = this.touchPending = false
    this.releaseAge = 1
  }
}

// The two authored strides share contact markers at phase 0 and 1/2.
// The travel between markers comes from the character controller.
const exploration = { cycle: 28 / 60, stance: 0.19, lift: 0.49, arm: 0.78 }
const armedRun = { cycle: 26 / 60, stance: 0.208, lift: 0.34, arm: 0.48 }

export class Locomotion {
  readonly feet: [Foot, Foot]
  readonly contacts: Vector3[] = []
  speed = 0
  phase = 0
  armed = 0
  weight = 0
  control = 0
  forwardLean = 0
  turnLean = 0
  clothLift = 0
  clothTurn = 0
  armSwing = 0
  private pushOff = 0
  private braking = 0
  private landing = 0
  private airBlend = 0
  private hipAdjustment = 0
  private distancePerCycle = 1
  private stance = 0.42
  private lift = 0
  private running = false
  private ready = false
  private wasGrounded = true
  private strideDirection = forward.clone()
  private travelVelocity = new Vector3()
  private bodyForward = forward.clone()
  private bodySide = xAxis.clone()
  private delta = new Vector3()
  private ankle = new Vector3()
  private hip = new Vector3()
  private knee = new Vector3()
  private direction = new Vector3()
  private pole = new Vector3()
  private rotation = new Quaternion()
  private parentRotation = new Quaternion()
  private bend = new Quaternion()

  constructor(private root: Object3D, private nodes: Record<string, Object3D>) {
    this.feet = [
      new Foot(-1, nodes.ThighR, nodes.ShinR, nodes.FootR),
      new Foot(1, nodes.ThighL, nodes.ShinL, nodes.FootL),
    ]
  }

  reset() {
    this.phase = this.speed = this.weight = this.control = this.armed = 0
    this.pushOff = this.braking = this.landing = this.hipAdjustment = this.airBlend = 0
    this.forwardLean = this.turnLean = this.clothLift = this.clothTurn = this.armSwing = 0
    this.ready = this.running = false
    this.travelVelocity.set(0, 0, 0)
    this.wasGrounded = true
    this.contacts.length = 0
    for (const foot of this.feet) foot.reset()
  }

  update(dt: number, physics: Physics, turn: number, carry: Carry, free: boolean, swingArms: boolean) {
    this.contacts.length = 0
    const grounded = physics.grounded
    const wasRunning = this.running
    this.delta.subVectors(physics.pos, physics.previous).y = 0
    const distance = this.delta.length()
    const speed = dt > 0 ? distance / dt : 0
    const yaw = physics.facing
    this.bodyForward.set(Math.sin(yaw), 0, Math.cos(yaw))
    this.bodySide.set(Math.cos(yaw), 0, -Math.sin(yaw))
    if (!this.ready) this.strideDirection.copy(this.bodyForward)
    if (dt > 0)
      this.travelVelocity.lerp(this.delta.multiplyScalar(1 / dt), 1 - Math.exp(-26 * dt))
    if (this.travelVelocity.lengthSq() > 0.18 ** 2)
      this.strideDirection.copy(this.travelVelocity).normalize()
    const carryWeight = carry.state === 'drawn' ? 1
      : carry.state === 'drawing' ? smooth(carry.phase)
      : carry.state === 'sheathing' ? 1 - smooth(carry.phase) : 0
    this.armed = damp(this.armed, carryWeight, 16, dt)
    const acceleration = dt > 0 ? (speed - this.speed) / dt : 0
    this.speed = damp(this.speed, speed, 23, dt)
    this.running = free && grounded && speed > (this.running ? 0.29 : 0.56)
    const pace = clamp(this.speed / TUNE.move.speed, 0, 1)
    this.weight = damp(this.weight, this.running ? smooth(clamp(pace * 1.24, 0, 1)) : 0, 22, dt)
    this.control = damp(this.control, free ? 1 : 0, free ? 23 : 68, dt)
    this.pushOff = damp(this.pushOff, this.running ? clamp(acceleration / 82, 0, 1) : 0, 19, dt)
    this.braking = damp(this.braking, grounded ? clamp(-acceleration / 73, 0, 1) : 0, 20, dt)
    const lateral = Math.abs(this.strideDirection.dot(this.bodySide))
    const reverse = clamp(-this.strideDirection.dot(this.bodyForward), 0, 1)
    const cycle = mix(exploration.cycle, armedRun.cycle, this.armed)
    const shorter = 1 - 0.13 * lateral - 0.15 * reverse
    this.distancePerCycle = mix(0.84, TUNE.move.speed * cycle * shorter, pace)
    this.stance = mix(0.46, mix(exploration.stance, armedRun.stance, this.armed), pace)
    this.lift = mix(exploration.lift, armedRun.lift, this.armed) * (0.34 + 0.66 * pace)
    const landed = grounded && !this.wasGrounded
    if (landed) {
      const right = this.feet[0].point.y <= this.feet[1].point.y
      this.phase = right ? 0 : 0.5
      this.landing = 1
    } else if (this.running) {
      this.phase = (this.phase + Math.min(distance, TUNE.move.speed * 1.4 * dt) / this.distancePerCycle) % 1
    }
    this.landing = damp(this.landing, 0, 17, dt)
    this.airBlend = damp(this.airBlend, grounded ? 0 : 1, 27, dt)
    const turnTarget = clamp(turn, -1, 1)
    this.turnLean = damp(this.turnLean, turnTarget * (0.035 + 0.125 * this.weight), 19, dt)
    this.forwardLean = damp(
      this.forwardLean,
      this.weight * mix(0.29, 0.22, this.armed) * (1 - 0.4 * reverse)
        + 0.19 * this.pushOff - 0.19 * this.braking,
      24,
      dt,
    )
    this.clothLift = damp(this.clothLift, pace * pace * 0.39 + this.pushOff * 0.11, 9, dt)
    this.clothTurn = damp(this.clothTurn, turnTarget * pace * 0.26, 8, dt)
    this.armSwing = Math.cos(this.phase * tau) * this.weight
    this.poseBody(swingArms, grounded)

    if (this.control > 0.004) {
      for (const [index, foot] of this.feet.entries())
        this.placeFoot(foot, (this.phase + index * 0.5) % 1, physics, dt, free, landed, wasRunning)
      this.fitHips(dt, grounded)
      for (const foot of this.feet) {
        this.solve(foot)
        if (
          foot.planted && foot.touchPending &&
          foot.ankle.localToWorld(this.ankle.copy(ballOfFoot)).distanceToSquared(foot.plant) < 0.035 ** 2
        ) {
          this.contacts.push(foot.plant)
          foot.touchPending = false
        }
      }
    } else {
      for (const foot of this.feet) foot.reset()
    }
    this.wasGrounded = grounded
    this.ready = true
  }

  private poseBody(free: boolean, grounded: boolean) {
    const n = this.nodes
    const gain = this.control
    const step = (this.phase * 2) % 1
    const compression = Math.sin(Math.PI * clamp(step / 0.52, 0, 1))
    const float = Math.sin(Math.PI * clamp((step - 0.4) / 0.6, 0, 1))
    if (grounded) {
      n.Pelvis.position.y -= gain * (
        0.025 + this.armed * 0.025 + this.weight * (0.149 + 0.032 * compression - 0.043 * float)
        + this.landing * 0.048 + this.braking * 0.043
      )
      n.Pelvis.position.x += gain * (this.armSwing * -0.021 - this.turnLean * 0.12)
      n.Pelvis.position.z += gain * (0.045 * this.weight + 0.065 * this.pushOff)
      n.Pelvis.rotation.y += gain * this.armSwing * 0.23
      n.Pelvis.rotation.z += gain * (this.turnLean + this.armSwing * 0.049)
    }
    n.Chest.rotation.x += this.forwardLean * gain
    n.Chest.rotation.y -= this.armSwing * gain * mix(0.34, 0.19, this.armed)
    n.Chest.rotation.z += gain * (0.42 * this.turnLean - this.armSwing * 0.059)
    n.Head.rotation.x -= this.forwardLean * gain * 0.71
    n.Head.rotation.y += this.armSwing * gain * 0.093
    n.Head.rotation.z -= this.turnLean * gain * 0.68
    if (!free) return
    const arm = this.armSwing * mix(exploration.arm, armedRun.arm, this.armed) * gain
    n.ArmR.rotation.x += arm + gain * this.pushOff * 0.15
    n.ArmL.rotation.x -= arm - gain * this.pushOff * 0.15
    n.ArmR.rotation.z += gain * this.weight * 0.16
    n.ArmL.rotation.z -= gain * this.weight * 0.16
    n.ForeR.rotation.x -= gain * this.weight * 0.72 + arm * 0.16
    n.ForeL.rotation.x -= gain * this.weight * 0.72 - arm * 0.16
  }

  private placeFoot(
    foot: Foot, phase: number, physics: Physics, dt: number, free: boolean,
    landed: boolean, wasRunning: boolean,
  ) {
    const grounded = physics.grounded
    const swing = clamp((phase - this.stance) / (1 - this.stance), 0, 1)
    const aerial = grounded ? 0 : clamp(physics.vel.y / TUNE.move.jump, -1, 1)
    const distance = this.distancePerCycle * (0.54 * this.stance - phase + smooth(swing))
    const lift = this.lift * Math.sin(Math.PI * swing) ** 1.45
    const spread = 0.14 + Math.abs(this.strideDirection.dot(this.bodySide)) * 0.07 * this.weight
    const airSide = foot.side < 0 ? 1 : -1
    foot.ground.copy(this.root.position)
      .addScaledVector(this.bodySide, spread * foot.side)
      .addScaledVector(this.bodyForward, -foot.side * (0.046 + this.armed * 0.055) * (1 - this.weight))
      .addScaledVector(this.strideDirection, distance * this.weight * (grounded ? 1 : 0.48))
    if (!grounded)
      foot.ground.addScaledVector(this.bodyForward, airSide * this.airBlend * (0.14 + 0.1 * Math.max(0, aerial)))
    foot.normal.copy(up)
    const hasFloor = grounded && physics.footGround(foot.ground, foot.normal)
    const stance = free && grounded && (hasFloor || foot.planted) && (!this.running || phase < this.stance)
    const entering = stance && !foot.inStance
    if (entering) {
      foot.plant.copy(foot.ground)
      foot.plantNormal.copy(foot.normal)
      foot.plantFacing.copy(this.bodyForward)
      foot.planted = true
      foot.touchPending = this.ready && (this.running || (landed && phase === 0))
    } else if (
      foot.planted && (!stance || foot.plant.distanceToSquared(foot.ground) > 0.32 ** 2
        || foot.plantFacing.dot(this.bodyForward) < 0.36 || (!this.running && wasRunning))
    ) {
      this.releaseFoot(foot)
    }
    foot.inStance = stance
    foot.releaseAge += dt
    if (foot.planted) {
      foot.point.copy(foot.plant)
      foot.normal.copy(foot.plantNormal)
    } else {
      foot.point.copy(foot.ground)
      const release = 26 * foot.releaseAge
      if (release < 7) foot.point.addScaledVector(foot.release, (1 + release) * Math.exp(-release))
      const airborneLift = this.airBlend * (
        0.08 * clamp(1 + aerial * 1.5, 0, 1) + Math.max(0, aerial) * (foot.side < 0 ? 0.35 : 0.23)
      )
      foot.point.y += grounded
        ? lift * this.weight
        : airborneLift + (1 - this.airBlend) * lift * this.weight
    }
    this.direction.copy(foot.planted ? foot.plantFacing : this.bodyForward)
      .addScaledVector(foot.normal, -this.direction.dot(foot.normal)).normalize()
    this.rotation.setFromUnitVectors(up, foot.normal)
    this.pole.copy(forward).applyQuaternion(this.rotation).cross(this.direction)
    const sin = this.pole.dot(foot.normal)
    const cos = this.direction.dot(this.pole.copy(forward).applyQuaternion(this.rotation))
    const yaw = Math.atan2(sin, cos)
    this.bend.setFromAxisAngle(up, yaw + foot.side * 0.08)
    const toe = grounded
      ? (0.68 * smooth(clamp((phase / this.stance - 0.43) / 0.57, 0, 1)) * (1 - swing)
        - 0.25 * swing) * this.weight
      : this.airBlend * (0.23 + aerial * 0.23)
    foot.orientation.copy(this.rotation).multiply(this.bend)
      .multiply(this.bend.setFromAxisAngle(xAxis, toe))
  }

  private targetAnkle(foot: Foot) {
    return this.ankle.copy(ballOfFoot).applyQuaternion(foot.orientation)
      .multiplyScalar(-this.root.scale.x).add(foot.point)
  }

  private releaseFoot(foot: Foot) {
    foot.planted = foot.touchPending = false
    foot.release.copy(foot.point).sub(foot.ground).y = 0
    foot.releaseAge = 0
  }

  private fitHips(dt: number, grounded: boolean) {
    let lower = 0
    if (grounded) for (const foot of this.feet) {
      if (!foot.planted) continue
      const ankle = this.targetAnkle(foot)
      const hip = foot.thigh.getWorldPosition(this.hip)
      const horizontal = (hip.x - ankle.x) ** 2 + (hip.z - ankle.z) ** 2
      const reach = (foot.shin.position.length() + foot.ankle.position.length()) * this.root.scale.x * 0.98
      lower = Math.max(lower, hip.y - ankle.y - Math.sqrt(Math.max(0, reach * reach - horizontal)))
    }
    lower = clamp(lower, 0, 0.15)
    this.hipAdjustment = Math.min(
      this.hipAdjustment + 2.7 * dt,
      Math.max(lower - 0.012, damp(this.hipAdjustment, lower, 37, dt)),
    )
    this.nodes.Pelvis.position.y -= this.hipAdjustment * this.control / this.root.scale.x
  }

  private solve(foot: Foot) {
    const { thigh, shin, ankle } = foot
    const scale = this.root.scale.x
    const a = shin.position.length() * scale, b = ankle.position.length() * scale
    const hip = thigh.getWorldPosition(this.hip)
    const target = this.targetAnkle(foot)
    const line = this.direction.subVectors(target, hip)
    const reach = (a + b) * 0.993
    const span = line.length()
    // Lift off as the support leg reaches its extension. Keep the following
    // swing continuous through the old world-space contact.
    if (foot.planted && span > reach + 0.021) this.releaseFoot(foot)
    const length = clamp(span, 0.18, reach)
    line.normalize()
    target.copy(hip).addScaledVector(line, length)
    const pole = this.pole.copy(this.bodyForward).addScaledVector(this.bodySide, foot.side * 0.12)
    pole.addScaledVector(line, -pole.dot(line)).normalize()
    const along = (a * a - b * b + length * length) / (2 * length)
    const knee = this.knee.copy(hip).addScaledVector(line, along)
      .addScaledVector(pole, Math.sqrt(Math.max(0, a * a - along * along)))
    this.aim(thigh, line.subVectors(knee, hip))
    this.aim(shin, line.subVectors(target, knee))
    shin.getWorldQuaternion(this.parentRotation).invert()
    ankle.quaternion.slerp(this.parentRotation.multiply(foot.orientation), this.control)
  }

  private aim(joint: Object3D, worldDirection: Vector3) {
    joint.parent!.getWorldQuaternion(this.parentRotation).invert()
    worldDirection.normalize().applyQuaternion(this.parentRotation)
    joint.quaternion.slerp(this.rotation.setFromUnitVectors(down, worldDirection), this.control)
  }
}
