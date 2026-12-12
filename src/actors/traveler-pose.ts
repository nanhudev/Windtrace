import {
  AnimationAction, AnimationClip, AnimationMixer, Euler, Object3D, Quaternion, Vector3,
} from 'three'
import { clamp, damp } from '../core/config'
import { Carry } from './carry'
import type { Physics } from '../core/physics'
import { Footwork } from './footwork'
import { TravelerFabric } from './fabric'
import { solveLimb, worldRotation } from './limbs'
import { HumanoidRig } from '../animation/humanoid-rig'
import { TwoHandGripIK } from '../animation/grip-ik'
import { Scabbard, sheathFocus } from './scabbard'
import { SwordMotion } from './sword-motion'
import { ProceduralAnimator } from '../animation/procedural-animator'
import { sampleCurve, type CombatActionId, type LocomotionId, type WeaponModuleSpec } from '../weapons/module'
import type { Pose } from './rig'

const v = () => new Vector3()
const q = () => new Quaternion()
const grip = v(), pole = v(), rear = v(), direction = v(), right = v()
const ray = v(), offsetPoint = v()
const forward = new Vector3(0, 0, 1), gripAxis = new Vector3(0,1,0)
const gripTurn = q(), wristMount = q()
const aim = q(), rollQ = q(), rootQ = q(), offset = q(), euler = new Euler()
const ease = (u: number) => {
  const t = clamp(u, 0, 1)
  return t * t * (3 - 2 * t)
}
type Joint = { bone: Object3D; bind: Quaternion; last: Quaternion }
const jointNames = [
  'Pelvis', 'Spine', 'Chest', 'Neck', 'Head', 'ClavR', 'ClavL', 'ArmR', 'ArmL', 'ForeR', 'ForeL',
  'HandR', 'HandL', 'ThighR', 'ThighL', 'ShinR', 'ShinL', 'FootR', 'FootL',
]

const sides = [
  { sign: -1, arm: 'ArmR', fore: 'ForeR', thigh: 'ThighR', shin: 'ShinR' },
  { sign: 1, arm: 'ArmL', fore: 'ForeL', thigh: 'ThighL', shin: 'ShinL' },
] as const

export class TravelerPose {
  fieldWind?: number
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
  private swingLag = 0
  private landing = 0
  private rebound = 0
  private dodge = 0
  private height = .865
  private rightWeight = 0
  readonly humanoid: HumanoidRig
  private readonly gripIK: TwoHandGripIK
  readonly animator: ProceduralAnimator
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
    private carry: Carry, private scabbard: Scabbard | undefined, private motion: SwordMotion,
    private readonly module: WeaponModuleSpec,
  ) {
    this.animator = new ProceduralAnimator(module, n)
    this.battle = mixer.clipAction(AnimationClip.findByName(clips, 'BattleStep')!).play()
    this.battle.weight = 0
    this.joints = jointNames.map(name => {
      const bone = n[name]
      return { bone, bind: bone.quaternion.clone(), last: bone.quaternion.clone() }
    })
    this.humanoid = new HumanoidRig(root, n)
    this.gripIK = new TwoHandGripIK(this.humanoid, n.Weapon, n.TsukaRear)
    this.footwork = new Footwork(root, n)
    this.fabric = new TravelerFabric(n)
    this.shoulders = [n.ClavR.position.clone(), n.ClavL.position.clone()]
  }

  reset() {
    this.ready = false
    this.trackingGuard = false
    this.roofSide = 0
    this.height = .865
    this.swingLag = this.landing = this.rebound = 0
    this.cycle = this.blend = this.inAir = this.locomotion = this.time = this.speedBefore = 0
    this.balance = this.rightWeight = this.brake = this.launch = this.dodge = 0
    this.velocity.set(0, 0, 0)
    for (const j of this.joints) j.last.copy(j.bind)
    this.footwork.reset()
    this.fabric.reset()
    this.animator.reset()
  }

  setFootGround(physics: Physics) {
    this.footwork.ground = physics
    this.scabbard?.setGround(at=>{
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
    const reach = this.n.BladeTip.position.length() - .045
    if (distance > reach) hilt.lerp(target, Math.min(.32, distance - reach) / distance)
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
      this.gripIK.fitMainTarget(hilt, orientation, 1)
    }
    if (roof > .6) this.roofSide = target.x < 0 ? -1 : 1
    return roof > .6
  }

  // The enemy's final fixed-step pose arrives after the player's pose. At a confirmed
  // clash resample the two hands against that exact blade before freezing the frame.
  meetGuard(base: Vector3, tip: Vector3) {
    if (this.carry.state !== 'drawn' || this.n.Weapon.parent !== this.n.RightHandSocket) return false
    this.trackGuard(base, tip)
    this.root.worldToLocal(this.n.HandR.getWorldPosition(grip))
    this.aimGuard(grip, this.desiredAim, .47)
    this.desiredGrip.copy(grip)
    const n = this.n, root = this.root
    root.localToWorld(right.copy(grip))
    n.Chest.localToWorld(pole.set(-.72,-.17,.085))
    solveLimb(n.ArmR, n.ForeR, n.HandR, right, pole, 1, root.scale.x)
    root.getWorldQuaternion(rootQ)
    worldRotation(n.HandR, aim.copy(this.desiredAim).premultiply(rootQ))
    if (this.module.gripMode==='two_hand') this.gripIK.apply(1)
    return true
  }

  update(
    dt: number, speed: number, grounded: boolean, vertical: number, pose: Pose, phase: number,
    stage: number, turn: number, land: number, pitchKick: number, rollKick: number,
    attackAction?: CombatActionId, sequence = 0,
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
    this.dodge = damp(this.dodge, pose === 'dodge' ? ease((phase+.04)/.23)*(1-ease((phase-.42)/.58)) : 0, 38, dt)
    const stance = this.blend, run = this.locomotion, air = this.inAir
    // Offset the shoulders from the step cycle and let the hips absorb the
    // landing first. Two low-pass responses form a short, signed rebound.
    this.landing = damp(this.landing, clamp(land / .16,0,1), 35,dt)
    this.rebound = damp(this.rebound,this.landing,10,dt)
    const landPulse = this.landing*1.46 - this.rebound*.58
    const death = pose === 'dead' ? ease(phase / .78) : 0
    const fall = pose === 'dead' ? ease((phase - .35) / .65) : 0
    const dash = this.dodge, hurt = pose === 'stagger' ? 1 : 0
    const distancePerCycle = .94 + (3.48 - .55 * stance) * run
    this.cycle = (this.cycle + meters / distancePerCycle) % 1
    const stepAngle=this.cycle * Math.PI * 2
    const stride = .93*Math.sin(stepAngle)-.07*Math.sin(3*stepAngle)
    const gait = (1 - air) * run * (1 - death) * (1 - dash * .84)
    for (const j of this.joints) j.bone.quaternion.copy(j.bind)
    this.idle.weight = 1 - gait
    this.run.weight = gait * (1 - stance)
    this.battle.weight = gait * stance
    this.idle.time = this.time % this.idle.getClip().duration
    this.run.time = this.cycle * this.run.getClip().duration
    this.battle.time = this.cycle * this.battle.getClip().duration
    this.mixer.update(0)

    const strike = attacking ? attackAction ?? this.module.stageActions[stage] : null
    m.step(attacking ? stage : -1, phase, speed, this.balance, land, dt, strike ? this.module.combatActions[strike] : undefined)
    const load = m.compression.value, lean = m.lean.value, hip = m.hip.value, shoulder = m.shoulder.value
    const brace = guard ? 1 : 0
    const guiding = c.state === 'sheathing' ? Math.sin(Math.PI * c.phase) ** 2
      : c.state === 'drawing' ? Math.max(.75 * Math.sin(Math.PI * c.phase), .9 * (this.scabbard?.presented ?? 0)) : 0
    const extension = c.state === 'sheathing' ? Math.sin(Math.PI * c.phase) ** 2
      : c.state === 'drawing' ? Math.max((this.scabbard?.presented ?? 0), ease(c.phase / .36) * (1 - ease((c.phase - .43) / .56))) : 0
    const settle = sheathFocus(c)
    const accel = dt > 0 ? clamp((speed - this.speedBefore) / dt, -70, 70) : 0
    this.speedBefore = speed
    this.brake = damp(this.brake, grounded ? clamp(-accel / 68, 0, 1) : 0, 18, dt)
    this.launch = damp(this.launch, grounded ? clamp(accel / 66, 0, 1) : 0, 18, dt)
    // Keep the planted legs quiet. Breathing belongs in the ribcage, with the
    // hood counter-rotating slightly so the gaze remains level.
    const breath = Math.sin(this.time*1.62)+.14*Math.sin(this.time*3.24-.6)
    this.swingLag = damp(this.swingLag,stride*gait,13+run*3,dt)
    const twist = (1-stance*.8)*(1-brace)*this.swingLag
    const roll = Math.sin(4*Math.PI*this.cycle-.72)*gait
    const quiet = (1 - stance) * (1 - run) * (1 - dash) * (1 - air) * (1 - death)
    const chestLift = .012*breath*quiet+.012*gait*Math.sin(2*stepAngle-.67)
    const shift = .012 * Math.sin(this.time * .87) * quiet
    const bind = guard ? m.parryLift.value : 0
    const nextY = .865 - .085 * stance - .058 * run - .095 * load - .075 * landPulse
      - .41 * death - .04 * brace - .21 * dash - .064 * this.brake - .031 * bind
      + .0015 * breath * quiet + .012*gait + .016*roll
    this.height = damp(this.height, nextY, grounded ? 26 : 16, dt)
    const bank = this.balance * run
    n.Pelvis.position.set(.028 * stride * gait + .039 * hip - .058 * bank + shift, this.height,
      .046 * this.launch + .046 * load + .19 * fall - .059 * this.brake)
    this.add('Pelvis', .092 * run + .18 * this.launch - .17 * this.brake - .10 * landPulse,
      hip + .089*twist - .18 * stance - .25 * dash + .052 * quiet, -.15 * bank + .032*twist + .1 * fall + shift)
    this.add('Spine', .145 * run - .016 * quiet + lean + .088 * landPulse + .094 * brace + .31 * death + .26 * dash,
      .43 * shoulder - .067*twist + .08 * stance - .036 * quiet, -.10 * bank - .14 * dash - shift)
    this.add('Chest', chestLift + .051 * stance + .13 * load + .67 * fall - .24 * hurt + pitchKick
      + .13 * dash + .074 * settle, .57 * shoulder - .115*twist + .18 * stance + .51 * guiding - .19 * brace,
      .105 * shoulder + rollKick - .05 * bank - .043 * bind)
    this.add('Head', .014 * quiet - chestLift - .18 * run - .08 * load + .036*roll + .32 * fall - .21 * dash,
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
      const armSwing = (1 - stance) * (.18*stride*gait + .23*this.swingLag)*sign
      this.add(arm, .075 - .11 * run + .09 * stance + armSwing - .58 * fall,
        0, sign * (.13 - .055 * quiet + .07 * run + .15 * dash))
      this.add(fore, -.25 - .64 * run + .21 * this.swingLag * sign + .026*breath*quiet, .08 * sign * quiet, 0)
      this.add(thigh, air * (forwardKnee ? -.81 : .30)
        - death * (forwardKnee ? 1.25 : .86) + dash * (forwardKnee ? -1.02 : .38),
        0, sign * (.06 + .13 * dash))
      this.add(shin, air * (forwardKnee ? 1.10 : .57)
        + death * (forwardKnee ? 1.99 : 1.71) + dash * (forwardKnee ? 1.52 : .46), 0, 0)
    }

    const raised = c.state === 'drawn' || c.state === 'sheathing'
    const gaitName = !grounded ? 'Jump' : landPulse > .12 ? 'Land' :
      speed > 7.9 ? 'Sprint' : speed > 3.6 ? 'Run' : speed > .18 ? 'Walk' : 'Idle'
    const locomotionId: LocomotionId = `${raised ? 'drawn' : 'sheathed'}${gaitName}`
    const parrying = guard && m.deflectionAge < this.module.combatActions.parry.duration
    const action = strike ?? (pose === 'dodge' ? 'dodge' : parrying ? 'parry' : guard ? 'guard' :
      c.state === 'drawing' ? 'draw' : c.state === 'sheathing' ? 'sheath' : null)
    const actionPhase = action === 'draw' || action === 'sheath' ? c.phase :
      parrying ? m.deflectionAge / this.module.combatActions.parry.duration : phase
    this.animator.apply(dt, locomotionId, this.cycle, action, actionPhase, m.wrist.value, load,
      strike ? sequence : c.serial)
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
      run, distancePerCycle, this.velocity, this.brake, dash, strike ? this.module.combatActions[strike].footwork : undefined,
    )

    const backCarry = this.module.backCarryPose
    const transfer = backCarry && (c.state==='drawing' || c.state==='sheathing')
    const stowed = backCarry ? c.state==='sheathed' || c.state==='sheathing' && c.phase>=.90
      : this.animator.weaponHandMode === 'sheathed'
    if (n.OffhandWeapon) {
      const sideSocket = stowed ? n.LeftHipScabbardSocket : n.LeftHandSocket
      if (n.OffhandWeapon.parent !== sideSocket) sideSocket.add(n.OffhandWeapon)
    }
    if (!this.scabbard) {
      const socket = stowed ? n.BackWeaponSocket : n.RightHandSocket
      if (n.Weapon.parent !== socket) {
        socket.add(n.Weapon)
        const carrier=stowed ? this.module.backCarryPose : undefined
        if (carrier) {
          n.Weapon.position.fromArray(carrier.position)
          n.Weapon.rotation.set(...carrier.rotation)
        } else {
          n.Weapon.position.set(0,0,0)
          n.Weapon.quaternion.identity()
        }
      }
    }
    const armed = c.state === 'drawing' || c.state === 'drawn' || (transfer && !stowed)
    this.rightWeight = damp(this.rightWeight, armed ? 1 : 0, attacking || guard ? 82 : 22, dt)
    grip.copy(this.animator.hilt)
    aim.copy(this.animator.aim)
    const bankAngle = this.animator.roll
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
    const coupled = this.module.gripMode!=='two_hand' ? 0 : this.animator.twoHandGripWeight * (1-death)
    // Play the authored blade arc in actor space, rotating the palm around the grip
    // while the opposite turn on the mount preserves the sampled cutting edge.
    const reverse=c.state==='drawn' ? this.animator.reverseGripWeight : 0
    gripTurn.setFromAxisAngle(gripAxis,Math.PI*reverse)
    if (this.rightWeight > .001) {
      grip.copy(this.desiredGrip)
      const recovery = this.module.combatActions.parry.hiltRecovery
      if (recovery && !attacking && c.state === 'drawn') {
        const amount = sampleCurve(recovery.seconds, m.deflectionAge)
        grip.addScaledVector(offsetPoint.fromArray(recovery.offset), amount)
      }
      this.gripIK.fitMainTarget(grip, this.desiredAim, coupled)
      root.localToWorld(right.copy(grip))
      n.Chest.localToWorld(pole.set(-.72,-.17,.085))
      solveLimb(n.ArmR, n.ForeR, n.HandR, right, pole, this.rightWeight, root.scale.x)
      root.getWorldQuaternion(rootQ)
      wristMount.copy(n.RightHandSocket.quaternion).multiply(gripTurn).invert()
      worldRotation(n.HandR, aim.copy(this.desiredAim).premultiply(rootQ).multiply(wristMount), this.rightWeight)
    }
    this.scabbard?.update(c, dt)
    if (n.Weapon.parent===n.RightHandSocket) {
      n.Weapon.position.set(0,0,0)
      n.Weapon.quaternion.copy(gripTurn)
      if (transfer) {
        // Cross the outside of the shoulder, then settle on the palm. Keep
        // the same attachment transform for rendering and sweep sampling.
        const mount=n.BackWeaponSocket, socket=n.RightHandSocket
        const mix=ease(c.state==='drawing' ? c.phase/(c.immediate?.56:.82) : (.90-c.phase)/.58)
        mount.localToWorld(rear.fromArray(backCarry.position))
        socket.getWorldPosition(right)
        rear.lerp(right,mix)
        const arc=4*mix*(1-mix)
        rear.add(offsetPoint.set(-.31*arc,.28*arc,0).applyQuaternion(root.quaternion))
        socket.worldToLocal(n.Weapon.position.copy(rear))
        mount.getWorldQuaternion(aim).multiply(offset.setFromEuler(euler.set(...backCarry.rotation)))
        socket.getWorldQuaternion(rootQ).invert()
        n.Weapon.quaternion.copy(aim).premultiply(rootQ).slerp(gripTurn,mix)
      }
    }

    const leftHandReady = c.state === 'drawn' || (c.state === 'drawing' && c.phase > .53)
    if (leftHandReady) {
      this.gripIK.apply(coupled * (1 - (this.scabbard?.handAtMouth ?? 0)))
    } else if (c.state === 'sheathed' && this.scabbard) {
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
      m.cloth.value + .38 * dash, root.rotation.y, pos.x, pos.z, death, dash, this.fieldWind)
    this.ready = true
  }
}
