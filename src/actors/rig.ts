import * as T from 'three'
import { Carry } from './carry'
import { Scabbard } from './scabbard'
import { getWeaponModule } from '../weapons/registry'
import type { CombatActionId, WeaponModuleSpec } from '../weapons/module'
import type { Sweep } from '../game/cut-geometry'
import { ActorBatch } from '../render/actor-batch'
import { TravelerBatch } from './traveler-batch'
import { buildTraveler } from './traveler-procedural'
import { daylight } from '../render/daylight'
import { clamp } from '../core/config'
import { Spring, SwordMotion, strikePose, strikeTravel } from './sword-motion'
import { TravelerPose } from './traveler-pose'
import { PoseHistory } from './pose-history'
import { EnemyMotion, type EnemyFrame } from './enemy-motion'
import { attacks } from '../game/enemy-attacks'
import { buildEnemy } from './enemy-models'
import { links } from '../weapons/arsenal'
export type Kind = 'traveler' | 'roamer' | 'beast' | 'guardian' | 'duelist' | 'wisp'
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
type WeaponVisuals = ReturnType<WeaponModuleSpec['buildVisuals']>
const visuals = new WeakMap<WeaponModuleSpec, WeaponVisuals>()
function template(module: WeaponModuleSpec) {
  let result = visuals.get(module)
  if (!result) {
    result = module.buildVisuals()
    visuals.set(module, result)
  }
  return result
}

export async function loadActors() {
  template(getWeaponModule('katana'))
}
const V = () => new T.Vector3()
const still = V()
// Inspection tools evaluate the same Hermite clip used by the posed traveler.
export function bladePose(stage: number, phase: number) {
  return strikePose(stage, strikeTravel(stage, phase))
}
export class Rig {
  root = new T.Group()
  carry: Carry
  scabbard?: Scabbard
  private ownedMaterials = new Set<T.Material>()
  private lash?: T.Object3D[]
  private stretch=0
  private neutralArms: { bone: T.Object3D; rotation: T.Quaternion }[] = []
  get exposed() {
    if (this.kind === 'traveler' && !this.scabbard)
      return this.nodes.Weapon.parent === this.nodes.RightHandSocket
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
  private enemyMotion?: EnemyMotion
  private enemyHit = { value: 0 }
  private enemyStance = { value: 0 }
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
  readonly offhandSweep?: Sweep
  private updateEyes?: (clock: number, focus: number, parry: number) => void
  constructor(public kind: Kind, readonly weaponModule = getWeaponModule('katana'), warden=0) {
    this.carry=new Carry(kind==='traveler' ? weaponModule : undefined)
    const avatar=kind==='traveler'?buildTraveler():undefined
    const clips=avatar?.animations ?? [new T.AnimationClip('Idle', 1, []), new T.AnimationClip('Run', 1, [])]
    const materials = new Map<T.Material, T.Material>()
    this.model=avatar?avatar.scene:buildEnemy(kind as Exclude<Kind,'traveler'>,warden)
    this.root.add(this.model)
    const kit = avatar ? template(weaponModule) : undefined
    if (avatar && kit) {
      const node = (name: string) => this.model.getObjectByName(name)!
      node('Weapon').add(kit.weaponMesh.clone(true))
      node('BladeBase').position.copy(kit.sockets.bladeBase)
      node('BladeTip').position.copy(kit.sockets.bladeTip)
      node('TsukaRear').position.copy(kit.sockets.offhandGripAnchor)
      if (kit.scabbardMesh) node('Sheath').add(kit.scabbardMesh.clone(true))
      if (kit.sockets.scabbardMouth) node('Mouth').position.copy(kit.sockets.scabbardMouth)
      if (kit.offhandMesh) {
        const offhand = new T.Group()
        offhand.name = 'OffhandWeapon'
        offhand.add(kit.offhandMesh.clone(true))
        if (kit.sockets.offhandBlade) {
          const base = new T.Object3D(), tip = new T.Object3D()
          base.name = 'OffhandBladeBase'
          tip.name = 'OffhandBladeTip'
          base.position.copy(kit.sockets.offhandBlade.base)
          tip.position.copy(kit.sockets.offhandBlade.tip)
          offhand.add(base, tip)
          this.offhandSweep = { a0: V(), a1: V(), b0: V(), b1: V() }
        }
        node('LeftHandSocket').add(offhand)
      }
      this.updateEyes = avatar.updateEyes
    }
    this.model.traverse((o) => {
      this.nodes[o.name] = o
      if (o instanceof T.Mesh) {
        const light = o.name === 'ChippedSteel' ? 'steel' : o instanceof T.SkinnedMesh ? 'actor' : 'surface'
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
            daylight(mat, 'enemy', this.enemyHit, this.enemyStance)
            if ((kind === 'guardian' || kind === 'duelist') && original.emissiveIntensity > 0 && original.emissive.getHex() !== 0)
              this.runeLights.push({ material: mat as T.MeshStandardMaterial, base: original.emissiveIntensity })
          }
          return mat
        }
        o.material = Array.isArray(o.material) ? o.material.map(finish) : finish(o.material)
        o.castShadow = true
        o.receiveShadow = true
      }
    })
    if (avatar && weaponModule.id==='chain') {
      this.lash=Array.from({length:links},(_,i)=>this.nodes['Link'+i])
      this.poseChain(0,0)
    }
    if (this.nodes.Sheath && this.nodes.Weapon && (!avatar || kit?.scabbardMesh))
      this.scabbard = new Scabbard(
        this.root,
        this.nodes,
        this.nodes.BladeTip.position.z,
        avatar ? { draw: weaponModule.combatActions.draw.events, sheath: weaponModule.combatActions.sheath.events } : undefined,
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
      .clipAction(T.AnimationClip.findByName(clips, 'Idle')!)
      .play()
    this.run = this.mixer
      .clipAction(T.AnimationClip.findByName(clips, 'Run')!)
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
      this.traveler = new TravelerPose(this.root, this.nodes, this.mixer, this.idle, this.run, clips, this.carry, this.scabbard, this.motion, weaponModule)
      this.poseHistory = new PoseHistory([
        ...this.neutralArms.map(joint => joint.bone),
        ...['Spine', 'Neck', 'ClavR', 'ClavL', 'FootR', 'FootL', 'Weapon', 'Sheath'].map(name => this.nodes[name]),
      ])
    } else {
      this.enemyMotion = new EnemyMotion(kind, this.root, this.model, this.nodes,warden)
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
    action?: CombatActionId, sequence = 0,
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
      this.impactPitch.step(0, dt), this.impactRoll.step(0, dt), action, sequence,
    )
    this.updateEyes?.(this.clock, pose === 'guard' || pose === 'cut' ? 1 : 0, clamp(this.motion.parryLift.value, 0, 1))
    if (this.lash) this.poseChain(dt,pose==='cut' ? phase : 0)
    this.sampleBlade()
  }
  private poseChain(dt:number,t:number) {
    const open=T.MathUtils.smoothstep(t,.06,.27)*(1-T.MathUtils.smoothstep(t,.55,.93))
    this.stretch=T.MathUtils.damp(this.stretch,open,open>this.stretch?58:24,dt)
    const span=.32+1.43*this.stretch
    const sway=.044+.049*this.stretch
    for(let i=0;i<links;i++) {
      const node=this.lash![i], u=(i+.5)/links
      node.position.set(sway*Math.sin(u*Math.PI),0,.1+span*u)
      node.scale.z=span/(links*.102)
      node.rotation.set(0,Math.atan(sway*Math.PI*Math.cos(u*Math.PI)/span),i%2*1.57+.44)
    }
    this.nodes.ChippedSteel.position.z=.10+span
    this.nodes.BladeTip.position.z=.30+span
  }
  trackGuard(base?: T.Vector3, tip?: T.Vector3) {
    this.traveler?.trackGuard(base, tip)
  }
  meetGuard(base: T.Vector3, tip: T.Vector3) {
    if (this.traveler?.meetGuard(base, tip)) this.captureBlade('BladeBase', 'BladeTip', false)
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
    const elite = this.kind === 'guardian' || this.kind === 'duelist'
    const charging = frame.state === 'windup' ? frame.phase : 0
    const pressure = frame.state === 'broken' || frame.state === 'dead' ? .05 :
      frame.state === 'idle' || frame.state === 'patrol' ? .20 : 1
    this.enemyStance.value = elite ? pressure * (.18 + charging * (frame.beat.danger ? .83 : .36) + (frame.second ? .22 : 0)) : 0
    for (const { material, base } of this.runeLights) {
      const light = frame.state === 'intro' ? .24 + frame.phase * .81 : .21 + .79 * pressure
      material.emissiveIntensity = base * light * (1 + charging * .51 + (frame.second ? .22 : 0))
    }
    const attack = frame.state === 'swing' || frame.state === 'windup'
    const tail = attack && frame.beat.style === 'tail'
    const stomp = attack && frame.beat.style === 'stomp'
    this.captureBlade(tail ? 'Tail' : stomp ? 'ShinR' : 'BladeBase',
      tail ? 'TailTip' : stomp ? 'FootR' : 'BladeTip')
  }
  private captureBlade(base = 'BladeBase', tip = 'BladeTip', advance = true) {
    this.scabbard?.capture()
    if (advance) {
      this.prevBase.copy(this.base)
      this.prevTip.copy(this.tip)
    }
    const secondary = this.offhandSweep
    if (secondary) {
      if (advance) { secondary.a0.copy(secondary.a1); secondary.b0.copy(secondary.b1) }
      this.nodes.OffhandBladeBase.getWorldPosition(secondary.a1)
      this.nodes.OffhandBladeTip.getWorldPosition(secondary.b1)
      if (!this.initialized) { secondary.a0.copy(secondary.a1); secondary.b0.copy(secondary.b1) }
    }
    this.nodes[base].getWorldPosition(this.base)
    this.nodes[tip].getWorldPosition(this.tip)
    if (!this.initialized || this.weaponSocket !== tip) {
      this.prevBase.copy(this.base)
      this.prevTip.copy(this.tip)
      this.initialized = true
    }
    this.weaponSocket = tip
    this.poseHistory?.capture(advance)
  }
  private sampleBlade() { this.captureBlade() }
  dispose() {
    this.traveler?.fabric.dispose()
    const body = this.nodes.TravelerBody
    if (body instanceof T.SkinnedMesh) body.skeleton.dispose()
    this.batch.dispose()
    if (this.kind !== 'traveler') this.model.traverse(node => {
      if (node instanceof T.SkinnedMesh) node.skeleton.dispose()
    })
    for (const material of this.ownedMaterials) material.dispose()
    this.ownedMaterials.clear()
    this.mixer.stopAllAction()
    this.mixer.uncacheRoot(this.model)
    this.root.removeFromParent()
  }
}
