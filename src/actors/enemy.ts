import { Vector3, type Mesh } from 'three'
import { distantSilhouette } from './distant'
import { Rig, type Kind } from './rig'
import { height } from '../world/terrain'
import { scoutHealth } from '../game/field'
import { TUNE, clamp, deltaAngle, damp } from '../core/config'
import type { Physics } from '../core/physics'
import { attacks, cueLead, impactStart, impactEnd, pickAttack, type EnemyAttack } from '../game/enemy-attacks'
import type { FightOrder } from '../game/combat-director'
import { duelRules, trialEntry } from '../game/duel'

export type EnemyKind = Exclude<Kind, 'traveler'>
export const foes = {
  roamer: { name: '草原游荡者', rank: 'normal', hp: 52, speed: 3.6, reach: 2.27,
    r: 0.39, h: 1.87, damage: 13, death: 0.51 },
  beast: { name: '疾风兽', rank: 'normal', hp: 44, speed: 5.8, reach: 4.35,
    r: 0.48, h: 1.44, damage: 15, death: 0.42 },
  guardian: { name: '石甲守卫', rank: 'elite', hp: 121, speed: 2.56, reach: 2.83,
    r: 0.68, h: 2.8, damage: 25, death: 0.88 },
  wisp: { name: '风翎斥候', rank: 'normal', hp: scoutHealth, speed: 3.05, reach: 12.2,
    r: .39, h: 1.96, damage: 13, death: .82 },
  duelist: { name: '残塔草原剑士', rank: 'boss', hp: 212, speed: 4.73, reach: 2.98,
    r: 0.44, h: 2.13, damage: 18, death: 1.3 },
} as const
export type EnemyRank = (typeof foes)[EnemyKind]['rank']
export type State =
  | 'idle' | 'patrol' | 'returning' | 'intro' | 'awaken' | 'chase'
  | 'windup' | 'swing' | 'recover' | 'stagger' | 'broken' | 'dead'

const probe = new Vector3(), wanted = new Vector3(), sample = new Vector3(), route = new Vector3()
const yawOffsets = [0.58, -0.58, 1.22, -1.22, 1.68, -1.68]
const poseHit = new Vector3()
const side = new Vector3(), own = new Vector3()
const PI = Math.PI

export class Enemy {
  readonly rig: Rig
  readonly spec
  readonly home = new Vector3()
  readonly pos = new Vector3()
  readonly previous = new Vector3()
  readonly knock = new Vector3()
  readonly hitDirection = new Vector3()
  hp: number
  camp = -1
  patrolRadius = 0
  state: State = 'chase'
  timer = 0
  duration = 1
  face = 0
  speed = 0
  ready = 0.55
  lastPoseStep = 0
  serial = 0
  landed = false
  flash = false
  charge = false
  materialFlash = 0
  hitPower = 0
  removed = false
  released = false
  second = false
  phaseBurst = false
  wakeSound = false
  stepSound = false
  outer = false
  feint = 0
  shot = false
  deathImpact = false
  attack: EnemyAttack
  attackIndex = 0
  attackLive = false
  posture = 0
  exposed = 0
  whiteAt = -Infinity
  get ranged() { return this.kind === 'wisp' }
  trialTier = -1
  private postureHold = 0
  private parryRecovery = 0
  private parrySide = 1
  private finishable = false
  private formal = false
  private warned = false
  private charged = false
  private nextPhase = false
  private air = 0
  private walked = 0
  private turnMemory = 0
  private distant?: Mesh
  private dormantClock = 0
  private lastSide = 0

  constructor(public id: number, public kind: EnemyKind, x: number, z: number, public slot: number, groundHeight = height,
    private readonly encounter?: {stage:number;boss:string}) {
    this.rig = new Rig(kind,undefined,encounter?.boss ? encounter.stage : 0)
    const base=foes[kind]
    this.spec = encounter ? { ...base, name:encounter.boss || base.name,
      rank:encounter.boss ? 'boss' as const : base.rank,
      hp:encounter.boss ? 225+encounter.stage*20 : Math.round(base.hp*(1.05+.045*encounter.stage)),
      speed:base.speed*(1.035+.009*encounter.stage), damage:base.damage+1+Math.floor(encounter.stage/2) } : base
    this.hp = this.spec.hp
    this.attack = attacks[kind][0]
    this.pos.set(x, groundHeight(x, z), z)
    this.previous.copy(this.pos)
    this.home.copy(this.pos)
    this.pose(0)
  }
  get alert() {
    return this.state !== 'idle' && this.state !== 'patrol' && this.state !== 'returning' && this.state !== 'dead'
  }
  get beat() { return this.attack.beats[this.attackIndex] }
  get phase() { return clamp(this.timer / this.duration, 0, 1) }
  get secondsToImpact() {
    if (this.state === 'windup') return (this.duration - this.timer) + this.beat.swing * this.beat.contact
    if (this.state === 'swing' && !this.landed) return this.beat.swing * this.beat.contact - this.timer
    return Infinity
  }
  get secondsToCue() { return this.secondsToImpact - cueLead }
  get cueShown() { return this.warned }
  announceCue() {
    if (this.warned) return false
    this.warned = this.flash = true
    return true
  }
  get active() {
    return this.state === 'swing' && !this.landed && !this.rangedBeat &&
      this.secondsToImpact <= impactStart && this.secondsToImpact >= -impactEnd
  }
  get rangedBeat() { return this.beat.style === 'wind-arrow' }
  get radial() { return this.beat.style === 'tail' || this.beat.style === 'stomp' }
  get canFinish() { return this.state === 'broken' && this.finishable }
  consumeFinish() { this.finishable = false }

  enterTrial(tier: number) {
    this.trialTier = tier
    this.formal = true
    this.enter('intro', trialEntry)
    this.rig.carry.draw('manual')
    this.rig.carry.advance(TUNE.carry.alertDraw)
    this.pose(0)
  }

  sees(player: Vector3, range: number) {
    const dx = player.x - this.pos.x, dz = player.z - this.pos.z
    const d = Math.hypot(dx, dz)
    return d <= range && (d < 2.1 || (dx * Math.sin(this.face) + dz * Math.cos(this.face)) / d >= 0.34)
  }
  get armored() {
    return this.kind === 'guardian' && this.state !== 'broken' || this.kind === 'duelist' &&
      (this.state === 'windup' || this.state === 'swing')
  }
  get canPunish() { return this.state === 'broken' }

  station(camp: number, patrol: number, viewer?: Vector3) {
    this.camp = camp
    this.patrolRadius = patrol
    this.home.copy(this.pos)
    this.enter(patrol ? 'patrol' : 'idle', 1)
    this.face = this.kind === 'duelist' ? PI * 0.08 : camp === 0 ? 0 : this.slot
    this.pose(0)
    if (!viewer || this.pos.distanceToSquared(viewer) > 25 ** 2) {
      this.distant = distantSilhouette(this.kind, this.rig.root)
      this.distant.visible = true
      this.rig.model.visible = false
    }
  }
  wake() {
    if (this.alert || this.state === 'dead') return
    this.enter('intro', this.spec.rank==='boss' ? 2.24 : this.kind==='guardian' ? .72 : .36)
    this.ready = 0.12
    this.wakeSound = true
    if (this.distant) this.distant.visible = false
    this.rig.model.visible = true
    if (this.kind === 'roamer') this.rig.carry.draw('alert')
  }
  retreat() {
    if (!this.alert) return
    this.enter('returning', 1)
    this.landed = true
    this.attackLive = false
    this.parryRecovery = 0
  }
  enter(s: State, duration: number) {
    if (this.state === 'broken' && s !== 'broken') {
      this.posture = 0
      this.finishable = false
    }
    this.state = s
    this.timer = 0
    this.duration = duration
  }
  wind(move = attacks[this.kind][0]) {
    if (this.rig.scabbard && move.beats[0].style !== 'iai' && this.rig.carry.state === 'sheathed')
      this.rig.carry.draw('alert')
    this.attack = move
    this.attackIndex = 0
    this.serial++
    this.attackLive = true
    this.loadBeat()
  }
  private loadBeat() {
    this.landed = this.warned = this.charged = false
    this.whiteAt = -Infinity
    const move = this.beat
    if (move.style === 'iai' && this.rig.carry.state === 'drawn') {
      this.rig.carry.sheath(false)
      this.rig.carry.duration = 0.29
    }
    this.enter('windup', move.wind)
  }
  contactNear(seconds: number) {
    return this.state === 'swing' && Math.abs(this.secondsToImpact) <= seconds
  }
  take(n: number, kx: number, kz: number, power: number) {
    if (this.state === 'dead') return false
    this.wake()
    this.hp = Math.max(0, this.hp - n)
    const plated = this.spec.rank !== 'normal'
    const releasing = this.beat.red && (this.state === 'swing' || this.state === 'windup' && this.phase > .60)
    const armor = (plated || releasing) && power < 6 && this.state !== 'broken'
    this.knock.set(kx, 0, kz).multiplyScalar(power * (armor ? .22 : .93))
    this.hitDirection.set(kx, 0, kz)
    this.hitPower = armor ? .37 : clamp(power / 4.6, .56, 1.4)
    this.materialFlash = .085
    if (!this.hp) {
      this.attackLive = false
      this.enter('dead', this.spec.death)
      return true
    }
    if (this.kind === 'duelist' && !this.second && this.hp < this.spec.hp * 0.5)
      this.nextPhase = true
    if (!this.formal && this.state !== 'broken' && this.state !== 'awaken' && !armor) {
      this.attackLive = false
      this.enter('stagger', power > 5 ? 0.26 : 0.15)
    }
    return false
  }
  addPosture(amount: number, direction?: Vector3) {
    if (this.formal || this.hp <= 0 || this.state === 'broken') return false
    this.postureHold = duelRules.postureRest
    this.posture = Math.min(1, this.posture + amount)
    return this.posture === 1 && this.break(direction, true)
  }

  showParry() {
    const blade = this.rig.tip, hilt = this.rig.base
    const localX = (blade.x - hilt.x) * Math.cos(this.face) - (blade.z - hilt.z) * Math.sin(this.face)
    this.parrySide = localX < -.04 ? -1 : 1
    this.parryRecovery = .44
  }

  deflect(direction: Vector3) {
    this.landed = true
    this.air = 0
    this.knock.copy(direction).multiplyScalar(this.kind === 'guardian' ? 2.45 : this.kind === 'duelist' ? 3.55 : 4.8)
    this.hitDirection.copy(direction)
    this.hitPower = 1.13
    if (this.state === 'swing')
      this.enter('recover', Math.max(0.20, this.beat.swing - this.timer + this.beat.recovery))
  }

  break(direction?: Vector3, forcePosture = false) {
    if (this.hp <= 0 || this.state === 'broken') return false
    this.landed = true
    this.air = 0
    this.attackLive = false
    if (direction) {
      const shove = this.kind === 'guardian' ? 2.9 : this.kind === 'beast' ? 5.8 : 4.1
      this.knock.copy(direction).multiplyScalar(shove)
      this.hitDirection.copy(direction)
    }
    this.hitPower = 1.2
    this.posture = forcePosture ? 1 : this.posture
    this.finishable = forcePosture
    this.enter('broken', duelRules.postureBreak)
    return true
  }

  private chooseAttack(distance: number, behind: boolean) {
    if (this.encounter?.boss && this.kind==='duelist' && this.encounter.stage>0) {
      const pattern = this.encounter.stage===1 ? [1,0,1,2] : this.encounter.stage===3 ? [0,4,2,1,5] : [2,4,1,5,0,3]
      if (!this.second || distance<=4.1) return attacks.duelist[pattern[this.serial%pattern.length]]
    }
    if (this.camp === 0 || this.trialTier === 0) return attacks.roamer[0]
    if (this.trialTier === 2) {
      const cycle = this.serial % 4
      return attacks.duelist[cycle === 1 ? 4 : cycle === 3 ? 5 : 1]
    }
    return pickAttack(this.kind, this.serial, distance, behind, this.second)
  }


  private pose(dt: number, physics?: Physics, turn = 0, travelled = 0) {
    poseHit.copy(this.hitDirection).applyAxisAngle(up, -this.face)
    const hit = this.hitPower
    this.rig.updateEnemy(dt, this.pos, this.face, {
      state: this.state, beat: this.beat, phase: this.phase, age: this.timer, travelled, feint: this.feint,
      turn, hit: poseHit, hitPower: hit, second: this.second, air: this.air, physics,
      parry: this.parryRecovery / .44, parrySide: this.parrySide,
    })
  }
  private steer(dx: number, dz: number, dt: number, physics: Physics, others: Enemy[]) {
    if (dt <= 0) return
    const speed = Math.hypot(dx, dz)
    if (speed < 0.001) return
    wanted.set(dx / speed, 0, dz / speed)
    side.set(0, 0, 0)
    for (const e of others) {
      if (e === this || e.state === 'dead' || Math.abs(e.pos.y - this.pos.y) > 1) continue
      own.subVectors(this.pos, e.pos).y = 0
      const distance = own.length()
      const safe = this.spec.r + e.spec.r + 0.24
      if (distance < safe && distance > 0.001)
        side.addScaledVector(own, (safe - distance) * 1.4 / (safe * distance))
    }
    wanted.add(side.clampLength(0, 1.15)).normalize()
    if (this.kind === 'beast') {
      own.subVectors(this.pos, physics.pos).y = 0
      const distance = own.length(), radius = 1.16
      if (distance > .001 && distance < radius + .34) {
        own.divideScalar(distance)
        const inward = wanted.dot(own)
        if (inward < 0) wanted.addScaledVector(own, -inward * (1 - clamp((distance-radius)/.34,0,1)))
        if (distance < radius) wanted.addScaledVector(own, (radius-distance)*1.9)
        if (wanted.lengthSq() < .0001) return
      }
    }
    probe.copy(this.pos).y += Math.min(0.78, this.spec.h * 0.53)
    const step = speed * dt
    const scan = Math.max(step + 0.055, this.spec.r * 1.38)
    route.copy(wanted)
    let gap = physics.enemyClearance(probe, route, scan, this.spec.r * 0.69)
    if (gap < scan - 0.025) {
      let best = -Infinity, chosenSide = this.lastSide
      const x = wanted.x, z = wanted.z
      for (const angle of yawOffsets) {
        const u = Math.cos(angle), w = Math.sin(angle)
        sample.set(x * u + z * w, 0, z * u - x * w)
        const clearance = physics.enemyClearance(probe, sample, scan, this.spec.r * 0.69)
        const score = clearance / scan + 0.45 * u + 0.08 * this.lastSide * Math.sign(angle)
        if (score > best && clearance > 0.04) {
          best = score
          gap = clearance
          route.copy(sample)
          chosenSide = Math.sign(angle)
        }
      }
      this.lastSide = chosenSide
    }
    this.pos.addScaledVector(route, Math.min(step, Math.max(0, gap - 0.018)))
    const limit = physics.extent - this.spec.r
    this.pos.x = clamp(this.pos.x, -limit, limit)
    this.pos.z = clamp(this.pos.z, -limit, limit)
    this.pos.y = physics.height(this.pos.x, this.pos.z)
  }
  private facePlayer(dx: number, dz: number, rate: number, dt: number) {
    this.face += clamp(deltaAngle(this.face, Math.atan2(dx, dz)), -dt * rate, dt * rate)
  }
  private restOrReturn(dt: number, distance: number, physics: Physics, others: Enemy[]) {
    const returning = this.state === 'returning'
    const angle = this.slot + this.timer * (this.kind === 'beast' ? 0.24 : 0.31)
    const patrolling = this.state === 'patrol'
    const x = this.home.x + (patrolling ? this.patrolRadius * Math.sin(angle) : 0)
    const z = this.home.z + (patrolling ? this.patrolRadius * 0.71 * Math.cos(angle) : 0)
    const dx = x - this.pos.x, dz = z - this.pos.z, length = Math.hypot(dx, dz)
    if (length > 0.13) {
      this.facePlayer(dx, dz, 3.2, dt)
      const speed = Math.min(returning ? 3.05 : 0.8, length * 2)
      this.steer(dx * speed / length, dz * speed / length, dt, physics, others)
    } else if (returning) {
      this.enter(this.patrolRadius ? 'patrol' : 'idle', 1)
      this.rig.carry.sheath(false)
    }
    const far = distance > 25 && !returning && this.rig.carry.state === 'sheathed'
    if (this.distant) {
      this.distant.visible = far
      this.rig.model.visible = !far
    }
    this.dormantClock += dt
    if (far || this.dormantClock < 1 / 32) return
    this.pose(this.dormantClock, physics, 0, this.pos.distanceTo(this.previous))
    this.dormantClock = 0
  }

  tick(dt: number, player: Vector3, others: Enemy[], order: FightOrder, physics: Physics, real = dt) {
    this.previous.copy(this.pos)
    this.lastPoseStep = dt
    this.flash = this.charge = this.shot = this.phaseBurst = this.stepSound = this.deathImpact = false
    this.timer += this.state === 'broken' || (this.state === 'intro' && this.formal) ? real : dt
    this.exposed = Math.max(0, this.exposed - real)
    this.postureHold = Math.max(0, this.postureHold - real)
    if (this.postureHold === 0 && this.state !== 'broken')
      this.posture = Math.max(0, this.posture - real * duelRules.postureDecay)
    this.ready = Math.max(0, this.ready - dt)
    this.hitPower = damp(this.hitPower, 0, 12, dt)
    this.parryRecovery = Math.max(0, this.parryRecovery - dt)
    if (this.state === 'dead') {
      if (this.released && this.timer >= this.duration + 0.15) this.removed = true
      else if (!this.released) {
        if (this.kind === 'beast' && this.knock.lengthSq() > 0.002) {
          this.steer(this.knock.x, this.knock.z, dt, physics, others)
          this.knock.multiplyScalar(Math.exp(-7 * dt))
        }
        this.pose(dt)
        this.deathImpact = this.phase >= (this.kind === 'guardian' ? 0.63 : 0.96)
      }
      return
    }
    if (dt <= 0) return
    const dx = player.x - this.pos.x, dz = player.z - this.pos.z
    const distance = Math.max(0.001, Math.hypot(dx, dz))
    if (!this.alert) {
      this.restOrReturn(dt, distance, physics, others)
      return
    }
    this.outer = !order.primary && this.state === 'chase'
    this.feint = this.outer ? Math.max(0, Math.sin(this.timer * 2.08 + this.slot) - .88) / .12 : 0
    const oldFace = this.face
    if ((this.nextPhase || this.kind === 'duelist' && !this.second && this.hp < this.spec.hp * .5) && this.state !== 'intro' && this.state !== 'broken') {
      this.nextPhase = false
      this.second = true
      this.phaseBurst = true
      this.attackLive = false
      this.enter('awaken', 0.73)
    }
    if (this.state === 'intro' || this.state === 'awaken') {
      this.facePlayer(dx, dz, this.kind === 'duelist' ? 3.1 : 6.8, dt)
      if (this.formal && distance > 3.25)
        this.steer(dx * 0.92 / distance, dz * 0.92 / distance, dt, physics, others)
      if (!this.formal && this.spec.rank==='boss' && this.state==='intro' && this.phase>.53 && distance>2.45) {
        const step=1.32*Math.sin(Math.PI*(this.phase-.53)/.47)
        this.steer(dx*step/distance,dz*step/distance,dt,physics,others)
      }
      if (this.state === 'intro' && this.phase > 0.43 && this.rig.carry.state === 'sheathed') {
        if (this.rig.carry.draw('alert') && this.kind === 'duelist')
          this.rig.carry.duration = [ .57,.72,.64,.47,.39 ][this.encounter?.stage??0] ?? .64
      }
      if (this.timer >= this.duration) {
        this.formal = false
        this.enter('chase', 1)
      }
    } else if (this.state === 'chase') {
      this.facePlayer(dx, dz, this.kind === 'guardian' ? 3.6 : 8, dt)
      const behind = Math.cos(deltaAngle(this.face, Math.atan2(dx, dz))) < 0.26
      const move = this.chooseAttack(distance, behind)
      const ranged = this.kind === 'wisp'
      const clear = !ranged || distance < move.beats[0].reach + .16 && !physics.blocked(
        probe.copy(this.pos).addScaledVector(up,.84), sample.set(dx/distance,0,dz/distance), distance-.36)
      if (clear && order.primary && this.ready <= 0 && distance <= move.beats[0].reach + 0.16 &&
          Math.abs(player.y - this.pos.y) < 1.4 && order.reserve(move)) {
        this.wind(move)
      } else {
        const center = order.primary ? player : order.anchor
        const vx = center.x - this.pos.x, vz = center.z - this.pos.z, length = Math.hypot(vx, vz)
        const stay = order.primary ? ranged ? (clear ? 6.2 : 2.4) : this.spec.reach * (this.kind === 'beast' ? 0.84 : 0.67) : 0.2
        if (length > stay + 0.07) {
          const speed = Math.min((length - stay) * 4, this.spec.speed * (order.primary ? 1 : 0.72))
          this.steer(vx * speed / length, vz * speed / length, dt, physics, others)
        } else if (order.primary && distance < stay * 0.67) {
          this.steer(-dx / distance * this.spec.speed, -dz / distance * this.spec.speed, dt, physics, others)
        } else if (ranged && order.primary && !clear) {
          this.steer(dz / distance * this.spec.speed, -dx / distance * this.spec.speed, dt, physics, others)
        }
      }
    } else if (this.state === 'windup') {
      const b = this.beat
      if (this.phase < 0.63) this.facePlayer(dx, dz, b.style === 'cross-leap' ? 5.3 : 7.1, dt)
      if (!this.charged) { this.charged = true; this.charge = true }
      if (!this.rangedBeat && this.secondsToCue <= 1e-9) this.announceCue()
      if (b.style === 'thrust' && this.phase < 0.4)
        this.steer(-Math.sin(this.face) * 1.29, -Math.cos(this.face) * 1.29, dt, physics, others)
      if (b.style === 'cross-leap' && this.phase < 0.6)
        this.steer(Math.cos(this.face) * 2.8, -Math.sin(this.face) * 2.8, dt, physics, others)
      if (b.style === 'iai' && this.timer >= this.duration - 0.085 && this.rig.carry.state !== 'drawn')
        this.rig.carry.draw('attack')
      if (this.timer >= this.duration) this.enter('swing', b.swing)
    } else if (this.state === 'swing') {
      const b = this.beat
      const drive = Math.sin(PI * Math.min(1, this.phase * 1.56)) * b.drive
      const close = distance >= (this.kind === 'beast' ? 1.23 : this.spec.r + .36)
      if (close && this.phase < 0.64)
        this.steer(Math.sin(this.face) * drive, Math.cos(this.face) * drive, dt, physics, others)
      if (b.style === 'leap' || b.style === 'cross-leap')
        this.air = Math.sin(PI * this.phase) * (b.style === 'leap' ? 0.37 : 0.25)
      if (b.style === 'stomp')
        this.air = 0.82 * Math.sin(PI * Math.min(1, this.phase / b.contact))
      if (this.rangedBeat && !this.landed && this.secondsToImpact <= 0) {
        this.landed = true
        this.shot = true
      }
      if (this.timer >= this.duration) {
        this.air = 0
        this.enter('recover', b.recovery)
      }
    } else if (this.timer >= this.duration) {
      if (this.state === 'recover' && this.attackLive && this.attackIndex + 1 < this.attack.beats.length) {
        this.attackIndex++
        this.loadBeat()
      } else {
        this.attackLive = false
        this.enter('chase', 1)
        this.ready = this.second ? 0.24 : 0.38
      }
    }
    if (this.knock.lengthSq() > 0.002) {
      this.steer(this.knock.x, this.knock.z, dt, physics, others)
      this.knock.multiplyScalar(Math.exp(-10 * dt))
    }
    const travelled = this.pos.distanceTo(this.previous)
    this.speed = damp(this.speed, travelled / dt, 14, dt)
    this.walked += travelled
    if (this.walked >= (this.kind === 'guardian' ? 0.79 : this.kind === 'beast' ? 1.22 : 0.83)) {
      this.walked = 0
      this.stepSound = true
    }
    this.turnMemory = damp(this.turnMemory, clamp(deltaAngle(oldFace, this.face) / dt * 0.24, -1, 1), 13, dt)
    this.pose(dt, physics, this.turnMemory, travelled)
  }
}
const up = new Vector3(0, 1, 0)
