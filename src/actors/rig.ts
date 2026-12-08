import * as T from 'three'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { Carry } from './carry'
import { Scabbard, sheathPhases } from './scabbard'
import { loadTravelerWeapon } from './weapon-model'
import { daylight } from '../render/daylight'
import { WIND_SLASH_STAGE, clamp, damp, deltaAngle } from '../core/config'
import { Spring, SwordMotion, strikePose, strikeTravel } from './sword-motion'
import { Locomotion } from './locomotion'
import { PoseHistory } from './pose-history'
import type { Physics } from '../core/physics'
export type Kind = 'traveler' | 'roamer' | 'beast' | 'guardian' | 'duelist'
export type Pose =
  | 'idle'
  | 'walk'
  | 'cut'
  | 'guard'
  | 'windup'
  | 'swing'
  | 'stagger'
  | 'broken'
  | 'dead'
const library = new Map<Kind, GLTF>(),
  loader = new GLTFLoader()
let katana: T.Object3D, saya: T.Object3D
export async function loadActors() {
  const assets = import.meta.env.BASE_URL + 'assets/'
  const kinds: Kind[] = ['roamer', 'beast', 'guardian', 'duelist']
  const [, weapon] = await Promise.all([
    Promise.all(kinds.map(async (kind) => {
      library.set(kind, await loader.loadAsync(assets + kind + '.glb'))
    })),
    loader.loadAsync(assets + 'traveler.glb?weapon=separate').then((traveler) => {
      library.set('traveler', traveler)
      const tip = traveler.scene.getObjectByName('BladeTip')!.position.z
      return loadTravelerWeapon(tip)
    }),
  ])
  katana = weapon.katana
  saya = weapon.saya
}
const down = new T.Vector3(0, -1, 0),
  front = new T.Vector3(0, 0, 1),
  V = () => new T.Vector3(),
  Q = () => new T.Quaternion()
const A = V(),
  B = V(),
  C = V(),
  D = V(),
  E = V(),
  F = V(),
  G = V(),
  q1 = Q(),
  q2 = Q()
const smoother = (t: number) => {
  t = clamp(t, 0, 1)
  return t * t * (3 - 2 * t)
}
// Normalized phases define silhouettes. The same evaluated weapon sockets feed combat and trails.
export function bladePose(stage: number, t: number) {
  const open = stage === 3 ? 0.1 : 0.16,
    close = stage === 3 ? 0.75 : stage === 2 ? 0.77 : 0.72,
    travel = clamp((t - open) / (close - open), 0, 1),
    u = smoother(travel ** 0.79),
    rev = stage === 1
  const a =
    stage === 2
      ? -2.65 + 5.46 * u
      : rev
        ? 1.69 - 3.35 * u
        : stage === 3
          ? -1.08 + 2.44 * u
          : -1.69 + 3.38 * u
  const elevation = rev
    ? 0.61 - 1.07 * u
    : stage === 2
      ? -0.24 + 0.46 * u
      : stage === 3
        ? -0.55 + 1.03 * u
        : 0.16 - 0.22 * u
  const settle = smoother((t - close) / (1 - close))
  return {
    a:
      a +
      (rev ? -1 : 1) * (0.135 * Math.sin(Math.PI * settle) - 0.23 * settle) -
      (rev ? -1 : 1) * 0.1 * Math.sin(Math.PI * clamp(t / open, 0, 1)),
    elevation: elevation + 0.12 * settle,
  }
}
export class Rig {
  root = new T.Group()
  carry = new Carry()
  scabbard?: Scabbard
  locomotion?: Locomotion
  poseHistory?: PoseHistory
  private neutralArms: { bone: T.Object3D; rotation: T.Quaternion }[] = []
  private bandages: number[][] = []
  get exposed() {
    return (
      !this.scabbard ||
      this.carry.state === 'drawn' ||
      (this.carry.state === 'drawing' && this.carry.phase >= 0.72)
    )
  }
  model: T.Object3D
  nodes: Record<string, T.Object3D> = {}
  mixer: T.AnimationMixer
  run: T.AnimationAction
  idle: T.AnimationAction
  base = V()
  tip = V()
  prevBase = V()
  prevTip = V()
  clock = 0
  travel = 0
  private cloak = 0
  private runBlend = 0
  readonly motion = new SwordMotion()
  private turnPose = 0
  private impactPitch = new Spring(34, 0.67)
  private impactRoll = new Spring(31, 0.62)
  recoil(direction: T.Vector3, power: number) {
    const yaw = this.root.rotation.y,
      sn = Math.sin(yaw),
      cs = Math.cos(yaw)
    const mass = this.kind === 'guardian' ? 0.58 : 1
    const impulse = power * mass
    this.impactPitch.velocity = clamp(
      this.impactPitch.velocity +
        (direction.x * sn + direction.z * cs + 0.2 * direction.y) * impulse,
      -13,
      13,
    )
    this.impactRoll.velocity = clamp(
      this.impactRoll.velocity -
        (direction.x * cs - direction.z * sn) * impulse,
      -13,
      13,
    )
  }
  resetAction() {
    this.motion.reset()
    this.locomotion?.reset()
    if (this.poseHistory) this.poseHistory.ready = false
    this.impactPitch.reset()
    this.impactRoll.reset()
    this.turnPose = this.runBlend = this.cloak = 0
    this.bladeAngle = -1.43
    this.bladeElevation = -0.4
    this.bladeRoll = -0.16
    this.initialized = false
  }
  private initialized = false
  private bladeAngle = -1.43
  private bladeElevation = -0.4
  private bladeRoll = -0.16
  lastPose: Pose = 'idle'
  constructor(public kind: Kind) {
    const f = library.get(kind)!
    this.model = f.scene.clone(true)
    this.root.add(this.model)
    if (kind === 'traveler') {
      this.model.getObjectByName('Weapon')!.add(katana.clone(true))
      this.model.getObjectByName('Sheath')!.add(saya.clone(true))
    }
    this.model.traverse((o) => {
      this.nodes[o.name] = o
      if (o instanceof T.Mesh) {
        if (o.name.startsWith('BandageTail') && o.morphTargetInfluences)
          this.bandages.push(o.morphTargetInfluences)
        const parent = o.parent?.name
        const prop = parent === 'TravelerKatana' || parent === 'TravelerSaya'
        const light = o.name === 'ChippedSteel' ? 'steel' : prop ? 'surface' : 'actor'
        for (const mat of Array.isArray(o.material) ? o.material : [o.material])
          if (mat.isMeshStandardMaterial) daylight(mat, light)
        o.castShadow = true
        o.receiveShadow = true
      }
    })
    if (this.nodes.Sheath && this.nodes.Weapon)
      this.scabbard = new Scabbard(
        this.root,
        this.nodes,
        this.nodes.BladeTip.position.z,
      )
    for (const name of [
      'ArmR',
      'ForeR',
      'HandR',
      'ArmL',
      'ForeL',
      'HandL',
      'Chest',
      'Head',
      'Pelvis',
      'ThighR',
      'ThighL',
      'ShinR',
      'ShinL',
      'FootR',
      'FootL',
    ]) {
      const bone = this.nodes[name]
      if (bone)
        this.neutralArms.push({ bone, rotation: bone.quaternion.clone() })
    }
    this.mixer = new T.AnimationMixer(this.model)
    this.idle = this.mixer
      .clipAction(T.AnimationClip.findByName(f.animations, 'Idle')!)
      .play()
    this.run = this.mixer
      .clipAction(T.AnimationClip.findByName(f.animations, 'Run')!)
      .play()
    this.run.weight = 0
    this.root.scale.setScalar(
      kind === 'guardian'
        ? 1.57
        : kind === 'duelist'
          ? 1.14
          : kind === 'beast'
            ? 1.16
            : kind === 'roamer'
              ? 1.01
              : 1.04,
    )
    if (kind === 'traveler') {
      this.locomotion = new Locomotion(this.root, this.nodes)
      const bones: T.Object3D[] = [this.root]
      this.model.traverse((node) => {
        if (!(node instanceof T.Mesh)) bones.push(node)
      })
      this.poseHistory = new PoseHistory(bones)
    }
  }
  // Two-bone reach. Hand target and blade direction are in the actor's local coordinates.
  private reach(angle: number, elevation: number, reach: number, pose: Pose) {
    const n = this.nodes,
      upper = n.ArmR,
      fore = n.ForeR,
      hand = n.HandR
    upper.getWorldPosition(A)
    const guard = pose === 'guard',
      idle = pose === 'idle' || pose === 'walk'
    B.set(
      guard ? -0.08 : idle ? -0.38 : Math.sin(angle) * 0.43,
      guard ? 1.19 : idle ? 0.87 : 1.22 + Math.sin(elevation) * 0.34,
      guard ? 0.44 : idle ? 0.13 : Math.cos(angle) * 0.43 + 0.08,
    )
    if (this.kind === 'traveler' && (idle || pose === 'cut')) {
      // The hand keeps travelling out of the stroke while the feet can already run.
      const ext = this.motion.reach,
        sn = Math.sin(angle),
        cs = Math.cos(angle)
      B.set(
        -0.38 + ext * (0.38 + sn * 0.47),
        0.87 + ext * (0.32 + Math.sin(elevation) * 0.36),
        0.13 + ext * (cs * 0.47 - 0.044),
      )
      if (idle && this.locomotion) {
        B.y += 0.034 * this.locomotion.armSwing
        B.z -= 0.072 * this.locomotion.armSwing
      }
    }
    this.root.localToWorld(B)
    D.subVectors(B, A)
    let l = D.length()
    D.normalize()
    const scale = this.root.scale.x,
      a = 0.285 * scale,
      b = 0.26 * scale
    l = clamp(l, 0.06, (a + b) * 0.99)
    B.copy(A).addScaledVector(D, l)
    C.set(-0.8, 1.02, -0.06)
    this.root.localToWorld(C)
    C.sub(A).addScaledVector(D, -C.dot(D)).normalize()
    const along = (a * a - b * b + l * l) / (2 * l),
      side = Math.sqrt(Math.max(0, a * a - along * along))
    E.copy(A).addScaledVector(D, along).addScaledVector(C, side)
    const point = (joint: T.Object3D, dir: T.Vector3) => {
      joint.parent!.getWorldQuaternion(q1).invert()
      dir.normalize().applyQuaternion(q1)
      joint.quaternion.setFromUnitVectors(down, dir)
    }
    point(upper, F.subVectors(E, A))
    upper.updateWorldMatrix(false, false)
    point(fore, F.subVectors(B, E))
    fore.updateWorldMatrix(false, false)
    G.set(
      Math.sin(angle) * Math.cos(elevation),
      Math.sin(elevation),
      Math.cos(angle) * Math.cos(elevation),
    )
    this.root.getWorldQuaternion(q2)
    G.applyQuaternion(q2)
    hand.parent!.getWorldQuaternion(q1).invert()
    G.applyQuaternion(q1)
    hand.quaternion.setFromUnitVectors(front, G.normalize())
    hand.rotateZ(reach)
  }
  update(
    dt: number,
    pos: T.Vector3,
    yaw: number,
    speed: number,
    grounded: boolean,
    vertical: number,
    pose: Pose = 'idle',
    phase = 0,
    stage = 0,
    turn = 0,
    land = 0,
    physics?: Physics,
  ) {
    this.scabbard?.captureTransition(this.carry)
    this.clock += dt
    this.lastPose = pose
    this.root.position.copy(pos)
    this.root.rotation.set(0, yaw, 0)
    const n = this.nodes,
      beast = this.kind === 'beast'
    const move = pose === 'walk' || pose === 'idle'
    this.runBlend = damp(
      this.runBlend,
      clamp(speed / (beast ? 5 : 6.8), 0, 1),
      16,
      dt,
    )
    const w = this.runBlend * (grounded ? 1 : 0.17)
    const locomotion = physics && this.locomotion
    this.run.weight = locomotion && (move || pose === 'guard') ? 0 : w
    this.idle.weight = 1 - this.run.weight
    this.run.timeScale = 0.66 + speed * 0.095
    for (const bind of this.neutralArms)
      bind.bone.quaternion.copy(bind.rotation)
    this.mixer.update(dt)
    for (const bind of this.neutralArms)
      bind.rotation.copy(bind.bone.quaternion)
    this.carry.advance(dt)
    this.travel += speed * dt
    const stride = Math.sin(
        (this.run.time / this.run.getClip().duration) * Math.PI * 2,
      ),
      breath = Math.sin(this.clock * 2.55)
    this.model.rotation.set(0, 0, 0)
    this.model.position.set(0, 0, 0)
    if (beast) {
      n.Tail.rotation.y = 0.21 * Math.sin(this.clock * 6)
      n.Chest.position.y = 0.83 + Math.abs(stride) * 0.08 * w
      if (pose === 'windup') {
        n.Chest.rotation.x = -0.26 * phase
        n.Head.rotation.x = 0.23 * phase
      } else if (pose === 'swing') {
        n.Chest.rotation.x = 0.18 * Math.sin(phase * Math.PI)
        n.Head.position.z = 0.43 + 0.4 * Math.sin(Math.PI * phase)
      } else {
        n.Chest.rotation.x = 0
        n.Head.position.z = 0.43
      }
    } else {
      n.Pelvis.position.y =
        0.84 +
        Math.abs(stride) * 0.038 * w +
        0.011 * breath * (1 - w) -
        0.07 * clamp(land / 0.16, 0, 1)
      n.Pelvis.rotation.z = clamp(turn, -1, 1) * 0.09 * w
      n.Pelvis.rotation.x = -0.06 * w
      if (!grounded) {
        const up = clamp(vertical / 8, -1, 1)
        n.ThighR.rotation.x = -0.47 - 0.22 * up
        n.ThighL.rotation.x = 0.32 - 0.14 * up
        n.ShinR.rotation.x = 0.85
        n.ShinL.rotation.x = 0.46
      }
      let a = -1.43,
        e = -0.4,
        roll = -0.16
      const fighting = pose === 'cut' || pose === 'swing'
      const hero = this.kind === 'traveler'
      if (hero)
        this.motion.step(fighting ? stage : -1, phase, speed, turn, land, dt)
      if (fighting && hero) {
        const u = strikeTravel(stage, phase),
          p = strikePose(stage, u)
        a = p.a + this.motion.wrist.value
        e = p.elevation + this.motion.wrist.value * 0.36
        roll = p.roll + this.motion.wrist.value * 0.56
      } else if (fighting) {
        const p = bladePose(stage, phase)
        a = p.a
        e = p.elevation
        roll = 0.22
        n.Pelvis.rotation.y =
          0.19 * Math.sin(bladePose(stage, Math.min(1, phase + 0.075)).a)
        n.Chest.rotation.y =
          Math.sin(bladePose(stage, Math.min(1, phase + 0.028)).a) * 0.39
        n.Chest.rotation.z = Math.cos(a) * 0.11
        n.ArmL.rotation.set(-0.76, 0.1, -0.47)
        n.ForeL.rotation.x = -0.91
      }
      if (pose === 'windup') {
        const p = bladePose(stage, 0)
        a = p.a - 0.12 * Math.sin(phase * Math.PI)
        e = p.elevation + 0.43 * (1 - phase)
        n.Chest.rotation.y = -0.36 * phase
        n.Chest.rotation.x = -0.18 * phase
        n.ArmL.rotation.z = -0.31
      }
      if (this.kind === 'guardian' && (pose === 'windup' || pose === 'swing')) {
        const u = pose === 'windup' ? 0 : smoother((phase - 0.14) / 0.59)
        a = -0.32 + 0.92 * u
        e = 1.16 - 1.9 * u
        n.Chest.rotation.x = -0.19 + 0.55 * u
        n.Chest.rotation.y = -0.29 + 0.4 * u
        n.Pelvis.position.y -= 0.095 * (pose === 'windup' ? phase : 1 - u)
        n.ArmL.rotation.set(-0.92 + 0.59 * u, 0.1, -0.44)
      }
      if (pose === 'guard') {
        const deflect = hero ? this.motion.wrist.value : 0
        a = 0.74 + deflect
        e = 0.91 - 0.58 * deflect
        roll = 0.65 + deflect
        n.Chest.rotation.y = -0.24
        n.Chest.rotation.x = 0.1
        n.ArmL.rotation.set(-0.95, 0, -0.24)
        n.ForeL.rotation.x = -0.76
      }
      if (grounded && w < 0.035) {
        n.ThighR.rotation.set(-0.11, 0, -0.085)
        n.ThighL.rotation.set(0.085, 0, 0.09)
        n.ShinR.rotation.x = 0.15
        n.ShinL.rotation.x = 0.105
        if (!fighting && pose !== 'guard') {
          n.ArmL.rotation.set(0.11, 0, -0.08)
          n.ForeL.rotation.x = -0.32
        }
      }
      if (hero) {
        const m = this.motion
        n.Pelvis.rotation.y += m.hip.value
        n.Pelvis.rotation.z += 0.1 * m.shoulder.value
        n.Pelvis.position.x = 0.063 * m.hip.value
        n.Pelvis.position.z = 0
        n.Chest.rotation.y += m.shoulder.value
        n.Chest.rotation.x += m.lean.value
        n.Chest.rotation.z -= 0.15 * m.shoulder.value
        n.Head.rotation.y -= 0.34 * (m.hip.value + m.shoulder.value)
        if (pose !== 'guard') {
          n.ArmL.rotation.x -= m.reach * 0.83
          n.ArmL.rotation.z += m.reach * (-0.4 - 0.35 * m.shoulder.value)
          n.ForeL.rotation.x -= m.reach * (0.63 + 0.32 * m.hip.value)
        }
        if (fighting && stage === WIND_SLASH_STAGE) {
          const drop = smoother((phase - 0.17) / 0.33)
          const weight = Math.sin(Math.PI * phase)
          n.Chest.rotation.x += (-0.19 + 0.6 * drop) * weight
          n.Chest.rotation.z += (-0.28 + 0.62 * drop) * weight
          n.ArmL.rotation.x -= 0.65 * weight * (1 - drop)
        }
      }
      if (
        (fighting ||
          (hero && this.motion.compression.value > 0.09 && w < 0.16)) &&
        grounded
      ) {
        const weight = hero
            ? this.motion.compression.value
            : Math.sin(Math.PI * clamp(phase, 0, 1)),
          side = stage === 1 ? -1 : 1
        n.Pelvis.position.y -= weight * (stage === 2 ? 0.115 : 0.08)
        n.ThighR.rotation.set(
          -0.12 - weight * (side > 0 ? 0.45 : 0.18),
          0,
          -0.1 - weight * 0.12,
        )
        n.ThighL.rotation.set(
          0.09 + weight * (side > 0 ? 0.26 : 0.41),
          0,
          0.1 + weight * 0.13,
        )
        n.ShinR.rotation.x = 0.14 + weight * 0.3
        n.ShinL.rotation.x = 0.12 + weight * 0.16
        if (stage === 2 && fighting) {
          if (!hero) {
            this.model.rotation.y =
              Math.PI * 2 * smoother((phase - 0.085) / 0.78)
            n.Chest.rotation.y = 0.2 * Math.sin(a)
          }
          n.ThighR.rotation.y -= weight * 0.21
          n.ThighL.rotation.y = weight * 0.23
        }
      }
      if (hero) {
        const spin =
          fighting && stage === 2
            ? 2 * Math.PI * smoother((phase - 0.07) / 0.73)
            : 0
        this.turnPose +=
          deltaAngle(this.turnPose, spin) * (1 - Math.exp(-67 * dt))
        this.turnPose = deltaAngle(0, this.turnPose)
        this.model.rotation.y = this.turnPose
      }
      if (pose === 'broken' || pose === 'stagger') {
        n.Chest.rotation.x = pose === 'broken' ? 0.34 : -0.26
        n.Chest.rotation.z = 0.17
        n.Head.rotation.x = 0.24
      }
      if (locomotion && physics)
        locomotion.update(dt, physics, turn, this.carry, move || pose === 'guard', move)
      this.cloak = damp(
        this.cloak,
        clamp((locomotion?.speed ?? speed) / 9 + (grounded ? 0 : 0.4) + land * 2, 0, 1.3),
        6,
        dt,
      )
      n.Cape.rotation.set(
        0.045 + this.cloak * 0.28,
        0.045 * Math.sin(this.clock * 3) + turn * 0.08,
        0.012 * Math.sin(this.clock * 3.4),
      )
      n.Scarf.rotation.set(
        -0.2 + this.cloak * 0.37,
        Math.sin(this.clock * 5.5 + speed * 0.09) * 0.16 + turn * 0.15,
        0.08,
      )
      if (fighting && stage === 2)
        n.Cape.rotation.y -= 0.41 * Math.sin(phase * Math.PI)
      n.ScarfTip.rotation.set(
        0.19 * Math.sin(this.clock * 7),
        0.26 * Math.sin(this.clock * 5.5 - 0.8),
        0.08 * breath,
      )
      if (hero) {
        const drift = this.motion.cloth.value
        n.Cape.rotation.y += drift * 0.83
        n.Cape.rotation.z += drift * 0.22
        n.Cape.rotation.x += Math.abs(drift) * 0.2
        n.Scarf.rotation.y += drift * 0.97
        n.ScarfTip.rotation.y +=
          drift * 0.62 - this.motion.cloth.velocity * 0.032
      }
      if (locomotion) {
        n.Cape.rotation.x += locomotion.clothLift
        n.Cape.rotation.y += locomotion.clothTurn
        n.Cape.rotation.z += locomotion.turnLean * 0.55
        n.Scarf.rotation.x += locomotion.clothLift * 1.23
        n.Scarf.rotation.y += locomotion.clothTurn * 1.32
        n.ScarfTip.rotation.x += locomotion.clothLift * 0.62
        n.ScarfTip.rotation.y -= locomotion.clothTurn * 0.44
        if (move) {
          a -= locomotion.armSwing * 0.14
          e -= locomotion.weight * 0.09
          roll += locomotion.armSwing * 0.14
        }
      }
      const rate = fighting
        ? phase < 0.14
          ? 46
          : 116
        : pose === 'guard'
          ? 73
          : pose === 'windup'
            ? 23
            : 14
      this.bladeAngle = hero
        ? this.bladeAngle +
          deltaAngle(this.bladeAngle, a) * (1 - Math.exp(-rate * dt))
        : damp(this.bladeAngle, a, rate, dt)
      this.bladeElevation = damp(this.bladeElevation, e, rate, dt)
      this.bladeRoll = damp(this.bladeRoll, roll, rate, dt)
      if (
        this.scabbard &&
        (this.carry.state === 'drawing' || this.carry.state === 'sheathing')
      ) {
        const phase = this.carry.phase
        const pull = Math.sin(Math.PI * phase)
        const sheathing = this.carry.state === 'sheathing'
        n.Chest.rotation.y += 0.43 * (sheathing ? pull * pull : pull)
        if (sheathing) {
          const { push, seat } = sheathPhases
          const settle =
            smoother((phase - push) / (seat - push)) *
            (1 - smoother((phase - seat) / (1 - seat)))
          n.Chest.rotation.x += 0.08 * settle
          n.Chest.rotation.z -= 0.045 * settle
        }
      }
      if (
        !this.scabbard ||
        this.carry.state === 'drawn' ||
        this.carry.state === 'drawing'
      )
        this.reach(this.bladeAngle, this.bladeElevation, this.bladeRoll, pose)
      if (this.scabbard) this.scabbard.update(this.carry, dt)
    }
    if (pose === 'dead') {
      const sink = smoother(phase / 0.66),
        fall = smoother((phase - 0.27) / 0.73)
      if (beast) {
        n.Chest.position.y -= sink * 0.45
        n.Chest.rotation.z = fall * 0.59
        n.Head.rotation.x = 0.56 * fall
      } else {
        n.Pelvis.position.y -= sink * 0.42
        n.ThighR.rotation.x = -0.86 * sink
        n.ShinR.rotation.x = 1.7 * sink
        n.ThighL.rotation.x = -0.6 * sink
        n.ShinL.rotation.x = 1.58 * sink
        n.Chest.rotation.x = 0.94 * fall
        n.Head.rotation.x = 0.45 * fall
        n.Pelvis.rotation.z = 0.16 * fall
        n.ArmL.rotation.x = -0.67 * fall
      }
    }
    const pitchKick = this.impactPitch.step(0, dt),
      rollKick = this.impactRoll.step(0, dt)
    if (Math.abs(pitchKick) + Math.abs(rollKick) > 0.0001) {
      n.Chest.rotation.x += pitchKick
      n.Chest.rotation.z += rollKick
      n.Head.rotation.z -= rollKick * 0.3
      if (n.Cape) n.Cape.rotation.z -= rollKick * 0.35
    }
    // The flutter phases differ, while the cloth spring carries the fabric's lag through a cut.
    for (let i = 0; i < this.bandages.length; i++) {
      const weights = this.bandages[i]
      const wind = this.clock * (4.3 + 1.1 * i) + i * 1.7
      const lag = this.motion.cloth.value
      weights[0] = clamp(0.23 + 0.16 * Math.sin(wind) + 0.35 * this.runBlend + 0.51 * lag, 0, 0.87)
      weights[1] = clamp(0.19 + 0.15 * Math.sin(1.61 * wind + 0.8) - 0.59 * lag, 0, 0.82)
    }
    this.prevBase.copy(this.base)
    this.prevTip.copy(this.tip)
    n.BladeBase.getWorldPosition(this.base)
    n.BladeTip.getWorldPosition(this.tip)
    if (!this.initialized) {
      this.prevBase.copy(this.base)
      this.prevTip.copy(this.tip)
      this.initialized = true
    }
    this.poseHistory?.capture()
  }
  dispose() {
    this.mixer.stopAllAction()
    this.mixer.uncacheRoot(this.model)
    this.root.removeFromParent()
  }
}
