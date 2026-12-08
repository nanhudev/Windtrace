import { rootDistance } from '../actors/strokes'
import { Triangle, Vector3 } from 'three'
import type { EnemyRank } from '../actors/enemy'
import { IAI_STAGE, TUNE, WIND_SLASH_STAGE, clamp, deltaAngle } from '../core/config'

export function windSlashHit(hp: number, maxHp: number, rank: EnemyRank) {
  const spec = TUNE.combat.windSlash
  const execute = hp > 0 && hp < maxHp * spec.executeRatio[rank]
  return {
    execute,
    damage: execute ? Math.ceil(hp) : spec.damageByRank[rank],
  }
}

export function windSlashRadius(phase: number) {
  const { open, close, range } = TUNE.combat.windSlash
  const progress = clamp((phase - open) / (close - open), 0, 1)
  return 0.65 + (range - 0.65) * (1 - (1 - progress) ** 2)
}

export function windSlashContact(
  origin: Vector3,
  facing: number,
  previous: number,
  front: number,
  foot: Vector3,
  r: number,
  h: number,
  contact: Vector3,
) {
  const spec = TUNE.combat.windSlash
  const dx = foot.x - origin.x,
    dz = foot.z - origin.z,
    distance = Math.hypot(dx, dz),
    back = Math.max(0, previous - spec.contactDepth)
  if (distance - r > front || distance + r < back) return false
  const angle = deltaAngle(facing, Math.atan2(dx, dz))
  const bearing = clamp(angle, -spec.halfAngle, spec.halfAngle)
  const radius = clamp(distance * Math.cos(angle - bearing), back, front)
  const x = Math.sin(angle) * distance - Math.sin(bearing) * radius
  const z = Math.cos(angle) * distance - Math.cos(bearing) * radius
  if (x * x + z * z > r * r) return false

  const arch = spec.arch * (radius / spec.range) * (1 - (bearing / spec.halfAngle) ** 2)
  const bladeY = origin.y + spec.height - Math.sin(bearing) * radius * spec.slope + arch
  if (foot.y > bladeY + spec.heightPadding || foot.y + h < bladeY - spec.heightPadding)
    return false
  contact.set(foot.x, clamp(bladeY, foot.y + h * 0.28, foot.y + h * 0.77), foot.z)
  return true
}
const tri = new Triangle(),
  nearest = new Vector3(),
  probe = new Vector3(),
  s0 = new Vector3(),
  s1 = new Vector3()
// The swept quadrilateral is tested against a vertical capsule. End and intermediate sphere samples
// cover its spine, including low contacts near the feet and overhead strikes.
export function swordContact(
  a0: Vector3,
  b0: Vector3,
  a1: Vector3,
  b1: Vector3,
  foot: Vector3,
  r: number,
  h: number,
  padding = 0.09,
  contact?: Vector3,
) {
  const lo = Math.min(r, h * 0.42),
    hi = Math.max(lo, h - lo),
    rr = (r + padding) ** 2
  const inside = (a: Vector3, b: Vector3, c: Vector3) => {
    tri.set(a, b, c)
    for (let j = 0; j <= 5; j++) {
      probe.set(foot.x, foot.y + lo + ((hi - lo) * j) / 5, foot.z)
      tri.closestPointToPoint(probe, nearest)
      if (nearest.distanceToSquared(probe) <= rr) {
        contact?.copy(nearest)
        return true
      }
    }
    return false
  }
  if (inside(a0, b0, b1) || inside(a0, b1, a1)) return true
  // At rest a collapsed triangle needs an explicit segment comparison.
  s0.subVectors(b1, a1)
  const len = s0.lengthSq() || 1
  for (let j = 0; j <= 5; j++) {
    probe.set(foot.x, foot.y + lo + ((hi - lo) * j) / 5, foot.z)
    s1.subVectors(probe, a1)
    nearest.copy(a1).addScaledVector(s0, clamp(s1.dot(s0) / len, 0, 1))
    if (nearest.distanceToSquared(probe) <= rr) {
      contact?.copy(nearest)
      return true
    }
  }
  return false
}
type SwordIntent = {
  windSlash?: boolean
  sheathed?: boolean
  holdGuard?: boolean
  stepping?: boolean
  guardDelay?: number
  finisher?: boolean
}
export class Sword {
  stage = -1
  time = 0
  buffer = 0
  guardLeft = 0
  guardCD = 0
  guarding = false
  guardAge = 0
  guardPoseLeft = 0
  private guardBuffer = 0
  private guardDelay = 0
  private iaiFollowup = 0
  stun = 0
  counterLeft = 0
  comboGrace = 0
  lastStage = -1
  seq = 0
  seen = new Set<number>()
  guardExtension = 0
  attackRate = 1
  guardOpened = false
  started = false
  get window() { return TUNE.combat.guardWindow + this.guardExtension }
  drive = 0
  get move() { return this.stage }
  get iai() { return this.stage === IAI_STAGE }
  get guardPhase() {
    return clamp((this.guardAge + TUNE.step) / TUNE.combat.guardRaise, 0, 1)
  }
  reset() {
    Object.assign(this, {
      stage: -1,
      drive: 0,
      time: 0,
      buffer: 0,
      guardLeft: 0,
      guardCD: 0,
      guarding: false,
      guardAge: 0,
      guardPoseLeft: 0,
      guardBuffer: 0,
      guardDelay: 0,
      iaiFollowup: 0,
      stun: 0,
      counterLeft: 0,
      comboGrace: 0,
      lastStage: -1,
      seq: 0,
      guardExtension: 0,
      attackRate: 1,
      guardOpened: false,
      started: false,
    })
    this.seen.clear()
  }
  get spec() {
    if (this.stage === WIND_SLASH_STAGE) return TUNE.combat.windSlash
    if (this.iai) return TUNE.combat.iai
    return this.stage === 3
      ? TUNE.combat.counter
      : TUNE.combat.attacks[Math.max(0, this.stage) as 0 | 1 | 2]
  }
  get phase() {
    return this.stage >= 0 ? this.time / this.spec.duration : 0
  }
  get active() {
    return (
      this.stage >= 0 &&
      this.phase >= this.spec.open &&
      this.phase <= this.spec.close
    )
  }
  get canCounter() {
    return this.stage < 0 && this.counterLeft > 0 && this.stun === 0
  }
  get pendingGuard() {
    return this.guardBuffer > 0
  }
  get canDefend() {
    const spec = this.spec
    return this.stage < 0 || ('guardCancel' in spec && this.phase >= spec.guardCancel)
  }
  get canStep() {
    return this.canDefend && this.stun <= TUNE.combat.stagger - TUNE.dodge.hitstunLock + 1e-9
  }
  cut(s: number) {
    this.stage = s
    this.time = 0
    this.buffer = 0
    this.seen.clear()
    this.seq++
    this.started = true
    this.lowerGuard()
  }
  tick(real: number, actorDt: number, strike: boolean, guard: boolean, intent: SwordIntent = {}) {
    const startWindSlash = intent.windSlash && (this.canCounter || intent.finisher)
    this.guardOpened = this.started = false
    this.drive = 0
    // Keep an early click through the committed part of a move with a combo link.
    if (this.stage < 0 || this.stage >= 2 && !this.iai)
      this.buffer = Math.max(0, this.buffer - real)
    this.guardBuffer = Math.max(0, this.guardBuffer - real)
    this.guardLeft = Math.max(0, this.guardLeft - real)
    if (this.guardDelay > 0) {
      const remaining = this.guardDelay - real
      this.guardDelay = Math.max(0, remaining)
      if (remaining <= 0) this.guardLeft = this.window + remaining
    }
    this.guardCD = Math.max(0, this.guardCD - real)
    this.guardPoseLeft = Math.max(0, this.guardPoseLeft - real)
    this.stun = Math.max(0, this.stun - real)
    this.counterLeft = Math.max(0, this.counterLeft - real)
    this.comboGrace = Math.max(0, this.comboGrace - real)
    if (startWindSlash) {
      this.counterLeft = 0
      this.cut(WIND_SLASH_STAGE)
      return
    }
    if (strike) this.buffer = TUNE.combat.inputBuffer
    if (guard) this.guardBuffer = TUNE.combat.inputBuffer
    const spec = this.spec
    if (!intent.stepping && this.stun <= 0 && this.canDefend && this.guardBuffer > 0) {
      this.stage = -1
      this.lastStage = -1
      this.guardBuffer = 0
      this.guardPoseLeft = TUNE.combat.guardPose
      if (this.guardCD <= 0) {
        this.guardDelay = intent.guardDelay ?? 0
        this.guardLeft = this.guardDelay > 0 ? 0 : this.window
        this.guardOpened = true
        this.guardCD = TUNE.combat.guardRecovery
      }
      this.buffer = 0
    }
    this.guarding =
      !intent.stepping && this.stage < 0 && this.stun === 0 &&
      (!!intent.holdGuard || this.guardPoseLeft > 0 || this.guardLeft > 0 || this.guardDelay > 0)
    this.guardAge = this.guarding ? this.guardAge + actorDt : 0
    if (this.stage >= 0) {
      const from = this.phase
      this.time += actorDt * this.attackRate
      if (actorDt > 0)
        this.drive = (rootDistance(this.move, this.phase) - rootDistance(this.move, from)) / actorDt
      const p = this.phase
      if (
        (this.stage < 2 || this.iai) &&
        'chain' in spec && p >= spec.chain &&
        this.buffer > 0
      )
        this.cut(this.iai ? this.iaiFollowup : this.stage + 1)
      else if (p >= 1) {
        this.lastStage = this.iai ? this.iaiFollowup - 1 : this.stage
        this.stage = -1
        this.comboGrace = TUNE.combat.comboGrace
      }
    }
    if (
      !intent.stepping &&
      this.stage < 0 &&
      this.buffer > 0 &&
      this.stun === 0 &&
      (!intent.holdGuard || this.canCounter || intent.finisher)
    ) {
      if (this.canCounter || intent.finisher) {
        this.counterLeft = 0
        this.cut(3)
      } else {
        const next = this.comboGrace > 0 && this.lastStage >= 0 && this.lastStage < 2
          ? this.lastStage + 1 : 0
        this.iaiFollowup = next === 1 ? 1 : 0
        this.cut(intent.sheathed ? IAI_STAGE : next)
      }
    }
  }
  windStep() {
    this.stage = this.lastStage = -1
    this.stun = this.drive = this.comboGrace = 0
    this.lowerGuard()
  }
  parry() {
    this.lowerGuard()
    this.guardCD = 0
    this.stage = -1
    this.lastStage = -1
    this.stun = 0
    this.counterLeft = TUNE.combat.counterGrace
    this.comboGrace = 0
  }
  hit(stun: number = TUNE.combat.stagger) {
    this.stage = -1
    this.lowerGuard()
    this.counterLeft = this.buffer = this.comboGrace = this.guardBuffer = 0
    this.lastStage = -1
    this.stun = stun
  }
  lowerGuard() {
    this.guardLeft = this.guardAge = this.guardPoseLeft = this.guardBuffer = this.guardDelay = 0
    this.guarding = false
  }
}
