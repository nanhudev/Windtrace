import { Vector3 } from 'three'
import { distantSilhouette } from './distant'
import type { Mesh } from 'three'
import { Rig, type Kind, type Pose } from './rig'
import { height } from '../world/terrain'
import { TUNE, clamp, deltaAngle, damp } from '../core/config'
import type { Physics } from '../core/physics'
export type EnemyKind = Exclude<Kind, 'traveler'>
export const foes = {
  roamer: {
    name: '草原游荡者',
    rank: 'normal',
    hp: 52,
    speed: 3.7,
    reach: 1.65,
    r: 0.4,
    h: 1.85,
    wind: 0.72,
    cut: 0.4,
    rest: 0.68,
    damage: 13,
  },
  beast: {
    name: '疾风兽',
    rank: 'normal',
    hp: 44,
    speed: 5.6,
    reach: 4.1,
    r: 0.51,
    h: 1.37,
    wind: 0.47,
    cut: 0.46,
    rest: 0.74,
    damage: 15,
  },
  guardian: {
    name: '石甲守卫',
    rank: 'elite',
    hp: 121,
    speed: 2.85,
    reach: 2.55,
    r: 0.62,
    h: 2.76,
    wind: 1.05,
    cut: 0.57,
    rest: 0.98,
    damage: 25,
  },
  duelist: {
    name: '草原剑士',
    rank: 'boss',
    hp: 212,
    speed: 4.55,
    reach: 1.95,
    r: 0.45,
    h: 2.16,
    wind: 0.62,
    cut: 0.36,
    rest: 0.65,
    damage: 18,
  },
} as const
export type EnemyRank = (typeof foes)[EnemyKind]['rank']
export type State =
  | 'idle'
  | 'patrol'
  | 'returning'
  | 'chase'
  | 'windup'
  | 'swing'
  | 'recover'
  | 'stagger'
  | 'broken'
  | 'dead'
const probe = new Vector3(),
  dir = new Vector3()
const detailRange = 12
const launchToContact = TUNE.combat.whiteLead - TUNE.combat.apexHold
export class Enemy {
  rig: Rig
  home = new Vector3()
  camp = -1
  patrolRadius = 0
  private distant?: Mesh
  private dormantClock = 0
  private impactPhase = 0.37
  get alert() {
    return (
      this.state !== 'idle' &&
      this.state !== 'patrol' &&
      this.state !== 'returning' &&
      this.state !== 'dead'
    )
  }
  station(camp: number, patrol: number, viewer: Vector3) {
    this.camp = camp
    this.patrolRadius = patrol
    this.home.copy(this.pos)
    this.enter(patrol ? 'patrol' : 'idle', 1)
    this.face = this.kind === 'duelist' ? Math.PI * 0.08 : this.slot
    this.rig.update(0, this.pos, this.face, 0, true, 0)
    this.distant = distantSilhouette(this.kind, this.rig.root)
    this.showDistant(Math.hypot(viewer.x - this.pos.x, viewer.z - this.pos.z) > detailRange)
  }
  private showDistant(far: boolean) {
    if (!this.distant) return
    this.distant.visible = far
    this.rig.model.visible = !far
  }
  wake() {
    if (
      this.state !== 'idle' &&
      this.state !== 'patrol' &&
      this.state !== 'returning'
    )
      return
    this.enter('chase', 1)
    this.ready = 0.5
    this.showDistant(false)
    this.rig.carry.draw('alert')
  }
  retreat() {
    if (!this.alert) return
    this.enter('returning', 1)
    this.landed = true
    this.warned = false
    this.combo = 0
  }
  spec
  hp: number
  state: State = 'chase'
  timer = 0
  duration = 1
  pos = new Vector3()
  previous = new Vector3()
  lastPoseStep = 0
  face = 0
  speed = 0
  ready = 0.55
  stage = 0
  serial = 0
  landed = false
  warned = false
  flash = false
  combo = 0
  knock = new Vector3()
  hitFlash = 0
  get armored() {
    return this.kind === 'duelist' &&
      (this.state === 'windup' || this.state === 'swing')
  }
  removed = false
  constructor(
    public id: number,
    public kind: EnemyKind,
    x: number,
    z: number,
    public slot: number,
  ) {
    this.rig = new Rig(kind)
    this.spec = foes[kind]
    this.hp = this.spec.hp
    this.pos.set(x, height(x, z), z)
    this.previous.copy(this.pos)
    this.rig.update(0, this.pos, 0, 0, true, 0)
  }
  enter(s: State, d: number) {
    this.state = s
    this.timer = 0
    this.duration = d
  }
  wind(distance: number = this.spec.reach) {
    this.combo = this.kind === 'duelist' ? this.serial % 3 : 0
    this.stage =
      this.kind === 'guardian' ? 1 : this.kind === 'duelist' ? this.combo : 0
    // The marker is sampled on the strike pose. A long pounce needs more travel before it reaches that pose.
    this.impactPhase = this.kind === 'beast' ? clamp((distance - 1.48) / (13.3 * this.spec.cut), 0.23, 0.48)
      : this.kind === 'guardian' ? 0.516 + clamp((distance - 2.12) * 0.05, -0.012, 0.026)
      : this.kind === 'duelist' ? [0.38, 0.38, 0.35][this.combo]
      : 0.37
    this.serial++
    this.warned = false
    this.landed = false
    this.enter(
      'windup',
      this.spec.wind *
        (this.kind === 'duelist' ? [1.22, 0.76, 1.64][this.combo] : 1),
    )
  }
  private swingPhase(time: number) {
    return time <= launchToContact
      ? this.impactPhase * Math.max(0, time) / launchToContact
      : clamp(this.impactPhase + (time - launchToContact) / this.spec.cut, 0, 1)
  }
  get phase() {
    return this.state === 'swing'
      ? this.swingPhase(this.timer)
      : clamp(this.timer / this.duration, 0, 1)
  }
  get secondsToImpact() {
    if (this.landed) return Infinity
    if (this.state === 'windup') return this.duration - this.timer + launchToContact
    if (this.state === 'swing') return launchToContact - this.timer
    return Infinity
  }
  get secondsToCue() {
    return this.secondsToImpact - TUNE.combat.whiteLead
  }
  get active() {
    return (
      this.state === 'swing' &&
      !this.landed &&
      this.timer + 1e-9 >= launchToContact &&
      this.phase < 0.79
    )
  }
  take(n: number, kx: number, kz: number, power: number) {
    if (this.state === 'dead') return false
    this.wake()
    const rooted = this.armored
    this.hp = Math.max(0, this.hp - n)
    this.hitFlash = 0.084
    this.knock.set(kx * power, 0, kz * power).multiplyScalar(rooted ? 0.08 : 1)
    if (this.hp <= 0) {
      this.enter('dead', 0.62)
      return true
    }
    if (
      this.state !== 'broken' &&
      !rooted &&
      (this.kind !== 'guardian' || this.state !== 'windup' || power > 6)
    )
      this.enter('stagger', power > 5 ? 0.28 : 0.15)
    return false
  }
  break() {
    this.enter(
      'broken',
      this.kind === 'guardian'
        ? TUNE.combat.heavyBreakTime
        : TUNE.combat.breakTime,
    )
    this.landed = true
  }
  move(dx: number, dz: number, dt: number, physics: Physics) {
    const len = Math.hypot(dx, dz)
    if (len < 0.0001) return
    dir.set(dx / len, 0, dz / len)
    probe.copy(this.pos)
    probe.y += Math.min(0.8, this.spec.h * 0.48)
    if (physics.blocked(probe, dir, len * dt + this.spec.r * 0.74)) {
      const sign = Math.sin(this.slot) > 0 ? 1 : -1
      const a = dir.x
      dir.x = -dir.z * sign
      dir.z = a * sign
      if (physics.blocked(probe, dir, len * dt + this.spec.r * 0.74)) return
    }
    this.pos.x = clamp(this.pos.x + dir.x * len * dt, -86, 86)
    this.pos.z = clamp(this.pos.z + dir.z * len * dt, -86, 86)
    this.pos.y = height(this.pos.x, this.pos.z)
  }
  tick(
    dt: number,
    target: Vector3,
    others: Enemy[],
    allow: boolean,
    physics: Physics,
  ) {
    this.previous.copy(this.pos)
    this.lastPoseStep = dt
    this.flash = false
    this.timer += dt
    if (this.state === 'dead') {
      if (this.timer >= this.duration) this.removed = true
      return
    }
    this.ready = Math.max(0, this.ready - dt)
    const dx = target.x - this.pos.x,
      dz = target.z - this.pos.z,
      d = Math.max(0.001, Math.hypot(dx, dz)),
      sx = dx / d,
      sz = dz / d
    let movement = 0
    if (
      this.state === 'idle' ||
      this.state === 'patrol' ||
      this.state === 'returning'
    ) {
      const returning = this.state === 'returning'
      const angle = this.slot + this.timer * 0.31
      const x =
        this.home.x +
        (returning || this.state === 'idle'
          ? 0
          : this.patrolRadius * Math.sin(angle))
      const z =
        this.home.z +
        (returning || this.state === 'idle'
          ? 0
          : 0.7 * this.patrolRadius * Math.cos(angle))
      const xDiff = x - this.pos.x,
        zDiff = z - this.pos.z,
        destination = Math.hypot(xDiff, zDiff)
      if (destination > 0.13) {
        movement = Math.min(returning ? 3.1 : 0.72, destination * 2)
        this.face += clamp(
          deltaAngle(this.face, Math.atan2(xDiff, zDiff)),
          -dt * 3.3,
          dt * 3.3,
        )
        this.move(
          (movement * xDiff) / destination,
          (movement * zDiff) / destination,
          dt,
          physics,
        )
      } else if (returning) {
        this.enter(this.patrolRadius ? 'patrol' : 'idle', 1)
        this.rig.carry.sheath(false)
      }
      const far = d > detailRange && !returning && this.rig.carry.state === 'sheathed'
      this.showDistant(far)
      this.speed = damp(this.speed, movement, 9, dt)
      if (far) {
        this.rig.root.position.copy(this.pos)
        this.rig.root.rotation.y = this.face
      } else {
        this.dormantClock += dt
        if (d < detailRange || this.dormantClock >= 1 / 30) {
          this.rig.update(
            this.dormantClock,
            this.pos,
            this.face,
            this.speed,
            true,
            0,
            this.speed > 0.21 ? 'walk' : 'idle',
          )
          if (this.kind === 'beast' && this.speed < 0.21)
            this.rig.nodes.Head.rotation.x =
              0.18 + 0.065 * Math.sin(this.timer * 1.7)
          this.dormantClock = 0
        }
      }
      return
    }
    this.showDistant(false)
    if (this.state === 'chase') {
      const face = Math.atan2(dx, dz)
      this.face += clamp(deltaAngle(this.face, face), -dt * 8, dt * 8)
      if (
        allow &&
        this.ready <= 0 &&
        d <= this.spec.reach + 0.1 &&
        Math.abs(target.y - this.pos.y) < 1.7
      ) {
        this.wind(d)
      } else {
        const stop = allow
          ? this.spec.reach * 0.82
          : 2.3 + 0.5 * Math.sin(this.slot)
        let mx = sx * clamp((d - stop) * 2, -0.8, 1),
          mz = sz * clamp((d - stop) * 2, -0.8, 1)
        if (!allow && d < 4) {
          mx += sz * 0.48 * Math.sin(this.slot)
          mz -= sx * 0.48 * Math.sin(this.slot)
        }
        for (const o of others) {
          if (o === this || o.state === 'dead') continue
          const x = this.pos.x - o.pos.x,
            z = this.pos.z - o.pos.z,
            l = Math.hypot(x, z),
            gap = this.spec.r + o.spec.r + 0.3
          if (l > 0.001 && l < gap) {
            mx += (x / l) * (gap - l) * 2
            mz += (z / l) * (gap - l) * 2
          }
        }
        const len = Math.hypot(mx, mz)
        movement = this.spec.speed * Math.min(1, len)
        this.move(
          (mx / (len || 1)) * movement,
          (mz / (len || 1)) * movement,
          dt,
          physics,
        )
      }
    } else if (this.state === 'windup') {
      if (this.phase < 0.63)
        this.face += clamp(
          deltaAngle(this.face, Math.atan2(dx, dz)),
          -dt * 4.5,
          dt * 4.5,
        )
      if (!this.warned && this.secondsToCue <= 1e-9) {
        this.warned = true
        this.flash = true
      }
      if (this.timer >= this.duration) {
        this.landed = false
        this.enter('swing', launchToContact + (1 - this.impactPhase) * this.spec.cut)
      }
    } else if (this.state === 'swing') {
      const lunge =
        this.kind === 'beast'
          ? 13.3
          : this.kind === 'duelist'
            ? 3.5
            : this.kind === 'guardian'
              ? 1.3
              : 1.65
      const movePhase = Math.min(0.66, this.phase) - Math.min(0.66, this.swingPhase(this.timer - dt))
      if (movePhase > 0 && d > this.spec.r + 0.35)
        this.move(
          Math.sin(this.face) * lunge,
          Math.cos(this.face) * lunge,
          movePhase * this.spec.cut,
          physics,
        )
      if (this.timer >= this.duration) {
        if (this.kind === 'duelist' && this.combo < 2 && d < 2.9) {
          this.wind(d)
        } else this.enter('recover', this.spec.rest)
      }
    } else if (this.timer >= this.duration) {
      this.enter('chase', 1)
      this.ready = this.kind === 'duelist' ? 0.18 : 0.32
    }
    if (
      d < this.spec.r + 0.31 &&
      Math.abs(this.pos.y - target.y) < 1.4
    )
      this.move(
        -sx * Math.min(5, (this.spec.r + 0.31 - d) * 32),
        -sz * Math.min(5, (this.spec.r + 0.31 - d) * 32),
        dt,
        physics,
      )
    if (this.knock.lengthSq() > 0.001) {
      this.move(this.knock.x, this.knock.z, dt, physics)
      this.knock.multiplyScalar(Math.exp(-12 * dt))
    }
    this.speed = damp(this.speed, movement, 14, dt)
    const pose: Pose =
      this.state === 'chase'
        ? this.speed > 0.2
          ? 'walk'
          : 'idle'
        : this.state === 'recover'
          ? 'idle'
          : this.state
    const raise = clamp(this.timer / Math.max(TUNE.step, this.duration - TUNE.combat.apexHold), 0, 1)
    const posePhase = this.state === 'windup' ? raise * raise * (3 - 2 * raise) : this.phase
    this.rig.update(
      dt,
      this.pos,
      this.face,
      this.speed,
      true,
      0,
      pose,
      posePhase,
      this.stage,
    )
  }
}
