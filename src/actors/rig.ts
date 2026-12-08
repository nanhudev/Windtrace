import * as T from 'three'
import { createEnemyModel } from '../procedural/enemies.mjs'
import { Carry } from './carry'
import { Scabbard } from './scabbard'
import { buildTravelerWeapon } from './weapon-model'
import { ActorBatch } from '../render/actor-batch'
import { TravelerBatch } from './traveler-batch'
import { buildTraveler, travelerBladeTip } from './traveler-procedural' 
import { daylight } from '../render/daylight'
import { clamp } from '../core/config'
import { Spring, SwordMotion } from './sword-motion'
import { TravelerPose } from './traveler-pose'
import { PoseHistory } from './pose-history'
import { EnemyMotion, type EnemyFrame } from './enemy-motion'
import { attacks } from '../game/enemy-attacks'
export type Kind = 'traveler' | 'roamer' | 'beast' | 'guardian' | 'duelist'
export type Pose =
  | 'idle'
  | 'walk'
  | 'cut'
  | 'guard'
  | 'dodge'
  | 'windup'
  | 'swing'
  | 'stagger'
  | 'broken'
  | 'dead'
type EnemyModelKind = Exclude<Kind, 'traveler'>
type ActorModel = { scene: T.Object3D; animations: T.AnimationClip[] }
export type ActorSource = (kind: EnemyModelKind) => ActorModel | Promise<ActorModel>
const library = new Map<Kind, ActorModel>()
let katana: T.Object3D
let saya: T.Object3D
export async function loadActors(source: ActorSource = createEnemyModel) {
  const kinds: EnemyModelKind[] = ['roamer', 'beast', 'guardian', 'duelist']
  const models = await Promise.all(kinds.map(kind => source(kind)))
  const weapon = buildTravelerWeapon(travelerBladeTip[2])
  for (let i = 0; i < kinds.length; i++) library.set(kinds[i], models[i])
  katana = weapon.katana
  saya = weapon.saya
}
const V = () => new T.Vector3()
const still = V()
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
  private ownedMaterials = new Set<T.Material>()
  private bandages: number[][] = []
  private neutralArms: { bone: T.Object3D; rotation: T.Quaternion }[] = []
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
  readonly motion = new SwordMotion()
  traveler?: TravelerPose
  readonly poseHistory: PoseHistory
  readonly batch: ActorBatch | TravelerBatch
  private travelerLook?: Pick<ReturnType<typeof buildTraveler>, 'eyes' | 'eyeGlow'>
  private enemyMotion?: EnemyMotion
  private enemyHit = { value: 0 }
  private runeLights: { material: T.MeshStandardMaterial; base: number }[] = []
  private weaponSocket = 'BladeTip'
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
    this.impactPitch.reset()
    this.impactRoll.reset()
    this.traveler?.reset()
    this.poseHistory?.reset()
    this.initialized = false
  }
  private initialized = false
  lastPose: Pose = 'idle'
  constructor(public kind: Kind) {
    const avatar=kind==='traveler'?buildTraveler():undefined
    const f = avatar ?? library.get(kind as EnemyModelKind)!
    const materials = new Map<T.Material, T.Material>()
    this.model=avatar?avatar.scene:f.scene.clone(true)
    this.travelerLook=avatar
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
        const light = o.name === 'ChippedSteel' ? 'steel' : 'surface'
        const finish = (original: T.Material) => {
          if (!(original instanceof T.MeshStandardMaterial)) return original
          if (kind === 'traveler') {
            daylight(original, light)
            return original
          }
          let mat = materials.get(original)
          if (!mat) {
            mat = original.clone()
            materials.set(original, mat)
            this.ownedMaterials.add(mat)
            daylight(mat, original.userData.moss ? 'enemy-stone' : 'enemy', this.enemyHit)
            if (kind === 'guardian' && original.emissiveIntensity > 0 && original.emissive.getHex() !== 0)
              this.runeLights.push({ material: mat as T.MeshStandardMaterial, base: original.emissiveIntensity })
          }
          return mat
        }
        o.material = Array.isArray(o.material) ? o.material.map(finish) : finish(o.material)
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
      this.traveler = new TravelerPose(this.root, this.nodes, this.mixer, this.idle, this.run, f.animations, this.carry, this.scabbard!, this.motion)
      this.poseHistory = new PoseHistory([
        ...this.neutralArms.map(joint => joint.bone),
        ...['Spine', 'ClavR', 'ClavL', 'FootR', 'FootL', 'Weapon', 'Sheath'].map(name => this.nodes[name]),
      ])
    } else {
      if (kind === 'beast') {
        for (const id of ['FR', 'FL', 'BR', 'BL']) {
          const foot = new T.Object3D()
          foot.name = 'Paw' + id
          foot.position.set(0, -.30, id.startsWith('F') ? .025 : -.045)
          this.nodes['Knee' + id].add(foot)
          this.nodes[foot.name] = foot
        }
        const tip = new T.Object3D()
        tip.position.set(0, .06, -.91)
        this.nodes.Tail.add(tip)
        this.nodes.TailTip = tip
      }
      this.enemyMotion = new EnemyMotion(kind, this.root, this.model, this.nodes)
      const joints: T.Object3D[] = []
      this.model.traverse((node) => { if (node.name) joints.push(node) })
      this.poseHistory = new PoseHistory(joints)
    }
    this.batch = avatar ? new TravelerBatch(this.root,this.model) : new ActorBatch(this.root, this.model)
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
  ) {
    this.clock += dt
    this.lastPose = pose
    if (this.kind !== 'traveler') {
      // The opening stages the same rigs without a live combat encounter.
      this.updateEnemy(dt, pos, yaw, {
        state: speed > .18 ? 'patrol' : 'idle', beat: attacks[this.kind][0].beats[0],
        phase, age: this.clock, travelled: speed * dt, turn, feint: 0,
        hit: still, hitPower: 0, second: false, air: 0,
      })
      return
    }
    this.root.position.copy(pos)
    this.root.rotation.set(0, yaw, 0)
    this.carry.advance(dt)
    this.traveler!.update(
      dt, speed, grounded, vertical, pose, phase, stage, turn, land,
      this.impactPitch.step(0, dt), this.impactRoll.step(0, dt),
    )
    this.clothTies(speed)
    const view=this.travelerLook!
    const blink=(this.clock+.22*Math.sin(this.clock*.72))%4.3
    view.eyes.scale.y=1-.95*Math.max(0,1-Math.abs(blink-.17)/.075)
    view.eyeGlow.value=pose==='guard'?.93+Math.abs(this.motion.wrist.value)*.34:
      pose==='cut'?.76+.30*Math.sin(Math.PI*phase):.68
    this.sampleBlade()
  }
  private clothTies(speed: number) {
    const run = clamp(speed / 9.4, 0, 1)
    const lag = this.motion.cloth.value
    for (let i = 0; i < this.bandages.length; i++) {
      const weights = this.bandages[i]
      const wind = this.clock * (4.3 + 1.1 * i) + i * 1.7
      weights[0] = clamp(.23 + .16 * Math.sin(wind) + .35 * run + .51 * lag, 0, .87)
      weights[1] = clamp(.19 + .15 * Math.sin(1.61 * wind + .8) - .59 * lag, 0, .82)
    }
  }
  setHitFlash(remaining: number) {
    this.enemyHit.value = clamp(remaining / .08, 0, 1)
  }
  updateEnemy(dt: number, pos: T.Vector3, yaw: number, frame: EnemyFrame) {
    this.root.position.copy(pos)
    this.root.rotation.set(0, yaw, 0)
    this.carry.advance(dt)
    this.enemyMotion!.update(dt, frame, this.carry)
    this.scabbard?.update(this.carry, dt)
    for (const { material, base } of this.runeLights) {
      const light = frame.state === 'idle' ? .15 : frame.state === 'intro' ? .15 + .85 * frame.phase : 1
      material.emissiveIntensity = base * light
    }
    const attack = frame.state === 'swing' || frame.state === 'windup'
    const tail = attack && frame.beat.style === 'tail'
    const stomp = attack && frame.beat.style === 'stomp'
    this.captureBlade(tail ? 'Tail' : stomp ? 'ShinR' : 'BladeBase',
      tail ? 'TailTip' : stomp ? 'FootR' : 'BladeTip')
  }
  private captureBlade(base = 'BladeBase', tip = 'BladeTip') {
    this.scabbard?.capture()
    this.prevBase.copy(this.base)
    this.prevTip.copy(this.tip)
    this.nodes[base].getWorldPosition(this.base)
    this.nodes[tip].getWorldPosition(this.tip)
    if (!this.initialized || this.weaponSocket !== tip) {
      this.prevBase.copy(this.base)
      this.prevTip.copy(this.tip)
      this.initialized = true
    }
    this.weaponSocket = tip
    this.poseHistory?.capture()
  }
  private sampleBlade() { this.captureBlade() }
  dispose() {
    this.traveler?.fabric.dispose()
    this.batch.dispose()
    for (const material of this.ownedMaterials) material.dispose()
    this.ownedMaterials.clear()
    this.mixer.stopAllAction()
    this.mixer.uncacheRoot(this.model)
    this.root.removeFromParent()
  }
}
