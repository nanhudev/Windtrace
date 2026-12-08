import {
  AnimationAction, AnimationClip, AnimationMixer, Euler, Object3D, Quaternion, Vector3,
} from 'three'
import { CHARGED_STAGE, clamp, damp } from '../core/config'
import { Carry } from './carry'
import type { Physics } from '../core/physics'
import { Footwork } from './footwork'
import { TravelerFabric } from './fabric'
import { solveLimb, worldRotation } from './limbs'
import { Scabbard, sheathFocus } from './scabbard'
import { SwordMotion, strikeDuration, strikePose, strikeTravel } from './sword-motion'
import { strokes } from './strokes'
import type { Pose } from './rig'

const v = () => new Vector3()
const q = () => new Quaternion()
const grip = v(), pole = v(), rear = v(), direction = v(), right = v()
const rightShoulder = v(), leftShoulder = v(), ray = v()
const forward = new Vector3(0, 0, 1)
const aim = q(), rollQ = q(), rootQ = q(), offset = q(), euler = new Euler()
const ease = (u: number) => {
  const t = clamp(u, 0, 1)
  return t * t * (3 - 2 * t)
}
type Joint = { bone: Object3D; bind: Quaternion; last: Quaternion }
const jointNames = [
  'Pelvis', 'Spine', 'Chest', 'Head', 'ClavR', 'ClavL', 'ArmR', 'ArmL', 'ForeR', 'ForeL',
  'HandR', 'HandL', 'ThighR', 'ThighL', 'ShinR', 'ShinL', 'FootR', 'FootL',
]

const sides = [
  { sign: -1, arm: 'ArmR', fore: 'ForeR', thigh: 'ThighR', shin: 'ShinR' },
  { sign: 1, arm: 'ArmL', fore: 'ForeL', thigh: 'ThighL', shin: 'ShinL' },
] as const

export class TravelerPose {
  readonly fabric: TravelerFabric
  private footwork: Footwork
  private joints: Joint[]
  private battle: AnimationAction
  private blend = 0
  private inAir = 0
  private locomotion = 0
  private cycle = 0
  private time = 0
  private speedBefore = 0
  private balance = 0
  private brake = 0
  private launch = 0
  private dodge = 0
  private height = .865
  private rightWeight = 0
  private leftWeight = 0
  private readonly stroke = { a: 0, elevation: 0, roll: 0 }
  private desiredGrip = v()
  private desiredAim = q()
  private incomingBase = v()
  private incomingTip = v()
  private guardTarget = v()
  private guardSegment = v()
  private guardStation = v()
  private guardCorrection = q()
  private trackingGuard = false
  private roofSide = 0
  private shoulders: [Vector3, Vector3]
  private previousPosition = v()
  private velocity = v()
  private groundContact = v()
  private groundNormal = v()
  private ready = false

  constructor(
    private root: Object3D, private n: Record<string, Object3D>, private mixer: AnimationMixer,
    private idle: AnimationAction, private run: AnimationAction, clips: AnimationClip[],
    private carry: Carry, private scabbard: Scabbard, private motion: SwordMotion,
  ) {
    this.battle = mixer.clipAction(AnimationClip.findByName(clips, 'BattleStep')!).play()
    this.battle.weight = 0
    this.joints = jointNames.map(name => {
      const bone = n[name]
      return { bone, bind: bone.quaternion.clone(), last: bone.quaternion.clone() }
    })
    this.footwork = new Footwork(root, n)
    this.fabric = new TravelerFabric(n)
    this.shoulders = [n.ClavR.position.clone(), n.ClavL.position.clone()]
  }

  reset() {
    this.ready = false
    this.trackingGuard = false
    this.roofSide = 0
    this.height = .865
    this.cycle = this.blend = this.inAir = this.locomotion = this.time = this.speedBefore = 0
    this.balance = this.rightWeight = this.leftWeight = this.brake = this.launch = this.dodge = 0
    this.velocity.set(0, 0, 0)
    for (const j of this.joints) j.last.copy(j.bind)
    this.footwork.reset()
    this.fabric.reset()
  }

  setFootGround(physics: Physics) {
    this.footwork.ground = physics
    this.scabbard.setGround(at=>{
      this.groundContact.copy(at)
      return physics.footGround(this.groundContact,this.groundNormal,this.root.position.y)
        ? this.groundContact.y : physics.height(at.x, at.z)
    })
  }
  get footContacts() {
    return this.footwork.contacts
  }

  private add(name: string, pitch: number, yaw: number, roll: number) {
    this.n[name].quaternion.multiply(offset.setFromEuler(euler.set(pitch, yaw, roll, 'YXZ')))
  }

  // Both hands solve against the same prop. Constraining the right-hand target to
  // the common reach keeps the rear grip available during the whole sweep.
  private fitGrip(target: Vector3, orientation: Quaternion, coupled: boolean) {
    const n = this.n, root = this.root
    root.worldToLocal(n.ArmR.getWorldPosition(rightShoulder))
    const r = (n.ForeR.position.length() + n.HandR.position.length()) * .977
    if (coupled) {
      root.worldToLocal(n.ArmL.getWorldPosition(leftShoulder))
      leftShoulder.sub(rear.copy(n.TsukaRear.position).applyQuaternion(orientation))
      const l = (n.ForeL.position.length() + n.HandL.position.length()) * .972
      for (let i = 0; i < 3; i++) {
        ray.subVectors(target, leftShoulder).clampLength(0, l)
        target.copy(leftShoulder).add(ray)
        ray.subVectors(target, rightShoulder).clampLength(0, r)
        target.copy(rightShoulder).add(ray)
      }
    } else {
      ray.subVectors(target, rightShoulder).clampLength(0, r)
      target.copy(rightShoulder).add(ray)
    }
  }

  trackGuard(base?: Vector3, tip?: Vector3) {
    this.trackingGuard = !!base && !!tip
    if (base && tip) {
      this.incomingBase.copy(base)
      this.incomingTip.copy(tip)
    }
  }

  private aimGuard(hilt: Vector3, orientation: Quaternion, bank: number) {
    const target = this.root.worldToLocal(this.guardTarget.copy(this.incomingBase))
    const line = this.root.worldToLocal(this.guardSegment.copy(this.incomingTip)).sub(target)
    // Pick the incoming steel nearest the forward crossing plane, away from its hilt.
    const offset = ray.set(.04, 1.35, 1.16).sub(target)
    let station = clamp(offset.dot(line) / Math.max(line.lengthSq(), 1e-8), .14, .97)
    // For a shaft already sweeping past the hip, bind on its forward portion.
    if (target.y < 1.66 && target.z > .30 && line.z < -.1) {
      station = Math.min(station, Math.max(.075, (.30 - target.z) / line.z))
    }
    target.addScaledVector(line, station)
    // A high hammer can run over the hood before its damaging beat. Present
    // the hilt on the incoming side, so the returning edge clears the temple.
    const high = ease((target.y - 1.66) / .30)
    const besideShoulder = Math.abs(target.x) > .37 && target.z > .055
    if (target.z < .21 && !besideShoulder && (high < .85 || target.z < -.56)) return false
    const roof = high * ease((.56 - target.z) / .57)
    const flank = ease((.59 - target.z) / .30) * ease((Math.abs(target.x) - .26) / .22)
    hilt.x += ((target.x < 0 ? -.255 : .255) - hilt.x) * Math.max(flank, roof)
    hilt.y += (1.34 - hilt.y) * roof
    hilt.y += (1.08 - hilt.y) * flank * (1 - roof)
    const distance = target.distanceTo(hilt)
    // Reach only for the excess. The two shoulder spheres still limit both hands.
    if (distance > 1.57) hilt.lerp(target, Math.min(.19, distance - 1.57) / distance)
    for (let i = 0; i < 3; i++) {
      direction.subVectors(target, hilt)
      const length = direction.length()
      if (length < .16) return false
      direction.divideScalar(length)
      const fraction = clamp((length - this.n.BladeBase.position.z) /
        (this.n.BladeTip.position.z - this.n.BladeBase.position.z), 0, 1)
      // The curved kissaki is offset from +Z. Aim the actual point on the socket segment.
      this.guardStation.lerpVectors(this.n.BladeBase.position, this.n.BladeTip.position, fraction).normalize()
      orientation.setFromUnitVectors(forward, direction)
        .multiply(rollQ.setFromAxisAngle(forward, bank))
        .multiply(this.guardCorrection.setFromUnitVectors(this.guardStation, forward))
      this.fitGrip(hilt, orientation, true)
    }
    if (roof > .6) this.roofSide = target.x < 0 ? -1 : 1
    return roof > .6
  }

  // The enemy's final fixed-step pose arrives after the player's pose. At a confirmed
  // clash resample the two hands against that exact blade before freezing the frame.
  meetGuard(base: Vector3, tip: Vector3) {
    if (this.carry.state !== 'drawn' || this.n.Weapon.parent !== this.n.HandR) return false
    this.trackGuard(base, tip)
    this.root.worldToLocal(this.n.HandR.getWorldPosition(grip))
    this.aimGuard(grip, this.desiredAim, .47)
    this.desiredGrip.copy(grip)
    const n = this.n, root = this.root
    root.localToWorld(right.copy(grip))
    root.localToWorld(pole.set(-.82, 1.015, -.06))
    solveLimb(n.ArmR, n.ForeR, n.HandR, right, pole, 1, root.scale.x)
    root.getWorldQuaternion(rootQ)
    worldRotation(n.HandR, aim.copy(this.desiredAim).premultiply(rootQ))
    n.TsukaRear.getWorldPosition(rear)
    root.localToWorld(pole.set(.79, 1.02, -.055))
    solveLimb(n.ArmL, n.ForeL, n.HandL, rear, pole, 1, root.scale.x)
    worldRotation(n.HandL, n.Weapon.getWorldQuaternion(aim))
    return true
  }

  update(
    dt: number, speed: number, grounded: boolean, vertical: number, pose: Pose, phase: number,
    stage: number, turn: number, land: number, pitchKick: number, rollKick: number,
  ) {
    const n = this.n, root = this.root, m = this.motion, c = this.carry
    const attacking = pose === 'cut', guard = pose === 'guard'
    const stanceGoal = c.state === 'drawn' ? 1 : c.state === 'drawing' ? ease(c.phase * 1.7)
      : c.state === 'sheathing' ? 1 - ease((c.phase - .68) / .32) : 0
    const pos = root.position
    this.time += dt
    direction.copy(pos).sub(this.previousPosition).y = 0
    const meters = this.ready ? Math.min(.19, direction.length()) : 0
    if (this.ready && dt > 0)
      this.velocity.lerp(direction.multiplyScalar(1 / dt), 1 - Math.exp(-26 * dt))
    this.previousPosition.copy(pos)
    this.blend = damp(this.blend, stanceGoal, 17, dt)
    this.locomotion = damp(this.locomotion, clamp(speed / 7.6, 0, 1), 15, dt)
    this.inAir = damp(this.inAir, grounded ? 0 : 1, grounded ? 22 : 17, dt)
    this.balance = damp(this.balance, clamp(turn, -1.5, 1.5), 12, dt)
    this.dodge = damp(this.dodge, pose === 'dodge' ? Math.sin(Math.PI * (.11 + .89 * phase)) : 0, 46, dt)
    const stance = this.blend, run = this.locomotion, air = this.inAir
    const landPulse = clamp(land / .16, 0, 1)
    const death = pose === 'dead' ? ease(phase / .78) : 0
    const fall = pose === 'dead' ? ease((phase - .35) / .65) : 0
    const dash = this.dodge, hurt = pose === 'stagger' ? 1 : 0
    const distancePerCycle = .94 + (3.48 - .55 * stance) * run
    this.cycle = (this.cycle + meters / distancePerCycle) % 1
    const stride = Math.sin(this.cycle * Math.PI * 2)
    const gait = (1 - air) * run * (1 - death) * (1 - dash * .84)
    for (const j of this.joints) j.bone.quaternion.copy(j.bind)
    this.idle.weight = 1 - gait
    this.run.weight = gait * (1 - stance)
    this.battle.weight = gait * stance
    this.idle.time = this.time % this.idle.getClip().duration
    this.run.time = this.cycle * this.run.getClip().duration
    this.battle.time = this.cycle * this.battle.getClip().duration
    this.mixer.update(0)

    m.step(attacking ? stage : -1, phase, speed, this.balance, land, dt)
    const load = m.compression.value, lean = m.lean.value, hip = m.hip.value, shoulder = m.shoulder.value
    const brace = guard ? 1 : 0
    const guiding = c.state === 'sheathing' ? Math.sin(Math.PI * c.phase) ** 2
      : c.state === 'drawing' ? Math.max(.75 * Math.sin(Math.PI * c.phase), .9 * this.scabbard.presented) : 0
    const extension = c.state === 'sheathing' ? Math.sin(Math.PI * c.phase) ** 2
      : c.state === 'drawing' ? Math.max(this.scabbard.presented, ease(c.phase / .36) * (1 - ease((c.phase - .43) / .56))) : 0
    const settle = sheathFocus(c)
    const accel = dt > 0 ? clamp((speed - this.speedBefore) / dt, -70, 70) : 0
    this.speedBefore = speed
    this.brake = damp(this.brake, grounded ? clamp(-accel / 68, 0, 1) : 0, 18, dt)
    this.launch = damp(this.launch, grounded ? clamp(accel / 66, 0, 1) : 0, 18, dt)
    // Keep the planted legs quiet. Breathing belongs in the ribcage, with the
    // hood counter-rotating slightly so the gaze remains level.
    const breath = Math.sin(this.time * 1.76)
    const quiet = (1 - stance) * (1 - run) * (1 - dash) * (1 - air) * (1 - death)
    const chestLift = .007 * breath * quiet
    const nextY = .865 - .085 * stance - .058 * run - .095 * load - .075 * landPulse
      - .41 * death - .04 * brace - .21 * dash - .064 * this.brake
      + .0015 * breath * quiet + .021 * Math.abs(stride) * gait
    this.height = damp(this.height, nextY, grounded ? 26 : 16, dt)
    const bank = this.balance * run
    n.Pelvis.position.set(.028 * stride * gait + .039 * hip - .046 * bank, this.height,
      .046 * this.launch + .046 * load + .19 * fall - .059 * this.brake)
    this.add('Pelvis', .067 * run + .12 * this.launch - .11 * this.brake - .10 * landPulse,
      hip - .18 * stance - .25 * dash, -.13 * bank + .1 * fall)
    this.add('Spine', .094 * run - .020 * quiet + lean + .085 * brace + .31 * death + .21 * dash,
      .43 * shoulder + .08 * stance, -.10 * bank - .14 * dash)
    this.add('Chest', chestLift + .051 * stance + .13 * load + .67 * fall - .24 * hurt + pitchKick
      + .13 * dash + .074 * settle, .57 * shoulder + .18 * stance + .51 * guiding - .19 * brace,
      .105 * shoulder + rollKick - .05 * bank)
    this.add('Head', .014 * quiet - chestLift - .13 * run - .08 * load + .32 * fall - .21 * dash,
      -.36 * (hip + shoulder) + .07 * brace, .062 * this.balance - .26 * rollKick)
    n.ClavR.position.copy(this.shoulders[0])
    n.ClavL.position.copy(this.shoulders[1])
    n.ClavR.position.x -= .082 * extension
    n.ClavL.position.x += .082 * extension
    n.ClavR.position.z += .025 * extension
    n.ClavL.position.z += .025 * extension
    this.add('ClavR', 0, -.14 * shoulder - .13 * brace, -.1 * load)
    this.add('ClavL', 0, .13 * shoulder + .15 * brace, .08 * load)

    for (const { sign, arm, fore, thigh, shin } of sides) {
      const forwardKnee = sign < 0
      const armSwing = (1 - stance) * .21 * stride * sign * gait
      this.add(arm, .075 - .11 * run + .09 * stance + armSwing - .58 * fall,
        0, sign * (.13 - .055 * quiet + .07 * run + .15 * dash))
      this.add(fore, -.23 - .30 * run + .11 * stride * sign * gait, 0, 0)
      this.add(thigh, air * (forwardKnee ? -.81 : .30)
        - death * (forwardKnee ? 1.25 : .86) + dash * (forwardKnee ? -1.02 : .38),
        0, sign * (.06 + .13 * dash))
      this.add(shin, air * (forwardKnee ? 1.10 : .57)
        + death * (forwardKnee ? 1.99 : 1.71) + dash * (forwardKnee ? 1.52 : .46), 0, 0)
    }

    // Blend sampled gait, anticipation and recoil as local quaternions, then set
    // world hand and foot contacts against the result.
    const follow = 1 - Math.exp(-dt * (attacking ? 53 : guard ? 52 : pose === 'dodge' ? 44 : 30))
    for (const j of this.joints) {
      if (!this.ready) j.last.copy(j.bone.quaternion)
      else j.last.slerp(j.bone.quaternion, follow)
      j.bone.quaternion.copy(j.last)
    }
    this.footwork.step(
      dt, this.cycle, speed, stance, air, attacking ? stage : -1, phase, death,
      run, distancePerCycle, this.velocity, this.brake, dash,
    )

    const armed = c.state === 'drawing' || c.state === 'drawn'
    this.rightWeight = damp(this.rightWeight, armed ? 1 : 0, attacking || guard ? 82 : 22, dt)
    let angle = -1.08, elevation = -.50, bankAngle = -.31
    grip.set(-.23, .988 - .11 * dash - .2 * fall, .31)
    if (attacking) {
      const u = strikeTravel(stage, phase - .012 / strikeDuration(stage))
      const stroke = strikePose(stage, u, this.stroke)
      angle = stroke.a + m.wrist.value
      elevation = stroke.elevation + .29 * m.wrist.value
      bankAngle = stroke.roll
      const extension = strokes[stage].hand * Math.sin(Math.PI * clamp(phase / .83, 0, 1))
      grip.set(.17 * Math.sin(angle), 1.138 + .27 * Math.sin(elevation) - .07 * load,
        .31 + .13 * Math.cos(angle) + extension)
      if (stage === CHARGED_STAGE) grip.y += .095 * Math.cos(phase * Math.PI)
    } else if (guard) {
      const raise = ease(phase), beat = m.parryLift.value
      grip.set(-.12 + .042 * raise + .044 * beat,
        1.08 + .114 * raise + .046 * beat + .006 * Math.sin(this.time * 4), .356 + .023 * raise)
      angle = -1.09 - .37 * raise + .57 * beat
      elevation = .035 + .345 * raise + .43 * beat
      bankAngle = .12 + .36 * raise - .42 * beat
    } else if(dash>.10) {
      grip.set(-.35,.86-.13*dash,.17)
      angle=-2.10
      elevation=-.15
      bankAngle=-2.28
    }
    direction.set(Math.sin(angle) * Math.cos(elevation), Math.sin(elevation), Math.cos(angle) * Math.cos(elevation))
    aim.setFromUnitVectors(forward, direction).multiply(rollQ.setFromAxisAngle(forward, bankAngle))
    const overhead = guard && this.trackingGuard && armed && this.aimGuard(grip, aim, bankAngle)
    if (this.roofSide && !overhead) {
      direction.copy(forward).applyQuaternion(this.desiredAim)
      if (armed && direction.z < .43 && direction.y > .24) {
        // Carry the point forward of the hood before lowering the hands across
        // the body. Dropping the hilt first drags the bound edge through silk.
        grip.x = this.roofSide * .255
        grip.y = 1.34
        direction.set(this.roofSide * .28, .68, .69).normalize()
        aim.setFromUnitVectors(forward, direction).multiply(rollQ.setFromAxisAngle(forward, .47))
      } else this.roofSide = 0
    }
    if (!this.ready) {
      this.desiredAim.copy(aim)
      this.desiredGrip.copy(grip)
    }
    const bladeFollow = 1 - Math.exp(-(attacking ? 122 : guard ? 83 : 22) * dt)
    this.desiredGrip.lerp(grip, bladeFollow)
    if (guard) {
      // Bound the travel into and out of the bind so a change of attacking side
      // cannot turn the sword across half the screen in one 120 Hz pose.
      direction.copy(forward).applyQuaternion(this.desiredAim)
      ray.copy(forward).applyQuaternion(aim)
      if (direction.x * ray.x < -.16 && (direction.z < .40 || ray.z < .25)) {
        // Take the front arc when switching flanks; the shortest quaternion
        // across the grip can otherwise sweep its long point behind the chest.
        direction.set(0, .36, .93).normalize()
        aim.setFromUnitVectors(forward, direction).multiply(rollQ.setFromAxisAngle(forward, .47))
      }
      this.desiredAim.rotateTowards(aim, Math.min(19 * dt, this.desiredAim.angleTo(aim) * bladeFollow))
    } else this.desiredAim.slerp(aim, bladeFollow)
    const coupled = (guard || attacking) && !death && dash < .35
    if (this.rightWeight > .001) {
      grip.copy(this.desiredGrip)
      this.fitGrip(grip, this.desiredAim, coupled)
      root.localToWorld(right.copy(grip))
      root.localToWorld(pole.set(-.82, 1.015, -.06))
      solveLimb(n.ArmR, n.ForeR, n.HandR, right, pole, this.rightWeight, root.scale.x)
      root.getWorldQuaternion(rootQ)
      worldRotation(n.HandR, aim.copy(this.desiredAim).premultiply(rootQ), this.rightWeight)
    }
    this.scabbard.update(c, dt)

    const twoHand = coupled ? 1 : c.state === 'drawn' ? .74 * (1 - .82 * dash) * (1 - death) : 0
    this.leftWeight = damp(this.leftWeight, twoHand, guard ? 86 : 49, dt)
    const leftHandReady = c.state === 'drawn' || (c.state === 'drawing' && c.phase > .53)
    if (leftHandReady && this.leftWeight > .001) {
      const gripWeight = this.leftWeight * (1 - this.scabbard.handAtMouth)
      n.TsukaRear.getWorldPosition(rear)
      root.localToWorld(pole.set(.79, 1.02, -.055))
      solveLimb(n.ArmL, n.ForeL, n.HandL, rear, pole, gripWeight, root.scale.x)
      n.Weapon.getWorldQuaternion(aim)
      worldRotation(n.HandL, aim, gripWeight)
    } else if (c.state === 'sheathed') {
      if(dash>.05) {
        n.Weapon.getWorldPosition(rear)
        root.localToWorld(pole.set(-.75,.92,-.05))
        solveLimb(n.ArmR,n.ForeR,n.HandR,rear,pole,dash*.86,root.scale.x)
        n.Weapon.getWorldQuaternion(aim)
        worldRotation(n.HandR,aim.multiply(rollQ.setFromAxisAngle(forward,Math.PI)),dash*.80)
      }
      const touch = Math.max(0, Math.cos(this.time * .68) - .76) / .24 * (1 - .68 * run) * .72
      root.localToWorld(pole.set(.69, 1, -.10))
      solveLimb(n.ArmL, n.ForeL, n.HandL, this.scabbard.sayaGrip, pole, touch * (1 - death), root.scale.x)
    }
    root.updateWorldMatrix(true, true)
    this.fabric.update(dt, speed, this.balance, vertical, land,
      m.cloth.value + .38 * dash, root.rotation.y, pos.x, pos.z, death, dash)
    this.ready = true
  }
}
