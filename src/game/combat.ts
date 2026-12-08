import { Triangle, Vector3 } from 'three'
import type { EnemyRank } from '../actors/enemy'
import { TUNE, WIND_SLASH_STAGE, clamp, deltaAngle } from '../core/config'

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

  // Find the closest point on the expanding annular sector to the capsule.
  const angle = deltaAngle(facing, Math.atan2(dx, dz))
  const bearing = clamp(angle, -spec.halfAngle, spec.halfAngle)
  const radius = clamp(distance * Math.cos(angle - bearing), back, front)
  const localX = Math.sin(bearing) * radius
  const localZ = Math.cos(bearing) * radius
  const x = Math.sin(angle) * distance - localX
  const z = Math.cos(angle) * distance - localZ
  if (x * x + z * z > r * r)
    return false

  const arch = spec.arch * (radius / spec.range) * (1 - (bearing / spec.halfAngle) ** 2)
  const bladeY = origin.y + spec.height - localX * spec.slope + arch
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
export class Sword {
  stage = -1
  time = 0
  buffer = 0
  guardLeft = 0
  guardCD = 0
  stun = 0
  counterLeft = 0
  comboGrace = 0
  lastStage = -1
  seq = 0
  seen = new Set<number>()
  readonly window = TUNE.combat.guardWindow
  started = false
  reset() {
    Object.assign(this, {
      stage: -1,
      time: 0,
      buffer: 0,
      guardLeft: 0,
      guardCD: 0,
      stun: 0,
      counterLeft: 0,
      comboGrace: 0,
      lastStage: -1,
      seq: 0,
      started: false,
    })
    this.seen.clear()
  }
  get spec() {
    if (this.stage === WIND_SLASH_STAGE) return TUNE.combat.windSlash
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
  get drive() {
    if (this.stage < 0) return 0
    const phase = clamp(this.phase, 0, 1)
    if (this.stage === WIND_SLASH_STAGE) {
      // Plant during the lift, then drive through the downward stroke.
      return Math.sin(Math.PI * clamp((phase - 0.12) / 0.62, 0, 1)) * 6.5
    }
    return Math.sin(Math.PI * phase) *
      (this.stage === 3 ? 9 : this.stage === 2 ? 3.5 : 3.9)
  }
  cut(s: number) {
    this.stage = s
    this.time = 0
    this.buffer = 0
    this.seen.clear()
    this.seq++
    this.started = true
    this.guardLeft = 0
  }
  tick(real: number, actorDt: number, strike: boolean, guard: boolean, windSlash = false) {
    const startWindSlash = windSlash && this.canCounter
    this.started = false
    this.buffer = Math.max(0, this.buffer - real)
    this.guardLeft = Math.max(0, this.guardLeft - real)
    this.guardCD = Math.max(0, this.guardCD - real)
    this.stun = Math.max(0, this.stun - actorDt)
    this.counterLeft = Math.max(0, this.counterLeft - real)
    this.comboGrace = Math.max(0, this.comboGrace - real)
    if (startWindSlash) {
      this.counterLeft = 0
      this.cut(WIND_SLASH_STAGE)
      return
    }
    if (strike) this.buffer = TUNE.combat.inputBuffer
    if (
      guard &&
      this.stun <= 0 &&
      this.guardCD <= 0 &&
      (this.stage < 0 ||
        (this.stage < 3 &&
          this.phase >= TUNE.combat.attacks[this.stage].guardCancel))
    ) {
      this.stage = -1
      this.lastStage = -1
      this.guardLeft = this.window
      this.guardCD = TUNE.combat.guardRecovery
      this.buffer = 0
    }
    if (this.stage >= 0) {
      this.time += actorDt
      const p = this.phase
      if (
        this.stage < 2 &&
        p >= TUNE.combat.attacks[this.stage].chain &&
        this.buffer > 0
      )
        this.cut(this.stage + 1)
      else if (p >= 1) {
        this.lastStage = this.stage
        this.stage = -1
        this.comboGrace = 0.21
      }
    }
    if (
      this.stage < 0 &&
      this.buffer > 0 &&
      this.stun === 0 &&
      (this.guardLeft <= 0 || this.counterLeft > 0) &&
      this.guardCD <= 0.26
    ) {
      if (this.counterLeft > 0) {
        this.counterLeft = 0
        this.cut(3)
      } else
        this.cut(
          this.comboGrace > 0 && this.lastStage >= 0 && this.lastStage < 2
            ? this.lastStage + 1
            : 0,
        )
    }
  }
  parry() {
    this.guardLeft = 0
    this.guardCD = 0
    this.stage = -1
    this.lastStage = -1
    this.stun = 0
    this.counterLeft = TUNE.combat.counterGrace
    this.comboGrace = 0
  }
  hit() {
    this.stage = -1
    this.guardLeft = this.counterLeft = this.buffer = this.comboGrace = 0
    this.lastStage = -1
    this.stun = TUNE.combat.stagger
  }
}
