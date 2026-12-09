import { rootDistanceAt, withinWindow, type WeaponModuleSpec } from '../weapons/module'
import { getWeaponModule } from '../weapons/registry'
import { Line3, Triangle, Vector3 } from 'three'
import { AIR_IAI_STAGE, IAI_STAGE, TUNE, CHARGED_STAGE, clamp } from '../core/config'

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
  for (let face = 0; face < 2; face++) {
    if (face === 0) tri.set(a0, b0, b1)
    else tri.set(a0, b1, a1)
    for (let j = 0; j <= 5; j++) {
      probe.set(foot.x, foot.y + lo + ((hi - lo) * j) / 5, foot.z)
      tri.closestPointToPoint(probe, nearest)
      if (nearest.distanceToSquared(probe) <= rr) {
        contact?.copy(nearest)
        return true
      }
    }
  }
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
type BladeSockets = { base: Vector3; tip: Vector3; prevBase: Vector3; prevTip: Vector3 }
const defenderEdge = new Line3(), incomingEdge = new Line3()
const onDefender = new Vector3(), onIncoming = new Vector3()

function edgeGap(defender: BladeSockets, incoming: BladeSockets, t: number) {
  defenderEdge.start.lerpVectors(defender.prevBase, defender.base, t)
  defenderEdge.end.lerpVectors(defender.prevTip, defender.tip, t)
  incomingEdge.start.lerpVectors(incoming.prevBase, incoming.base, t)
  incomingEdge.end.lerpVectors(incoming.prevTip, incoming.tip, t)
  return defenderEdge.distanceSqToLine3(incomingEdge, onDefender, onIncoming)
}

// Called only after a block/deflect is confirmed. The visual origin must follow
// both blades at the same instant, even when they crossed between physics poses.
export function bladeClashPoint(out: Vector3, defender: BladeSockets, impactPoint: Vector3, incoming?: BladeSockets) {
  defenderEdge.set(defender.base, defender.tip).closestPointToPoint(impactPoint, true, out)
  if (!incoming) return out
  let time = 1, bestGap = edgeGap(defender, incoming, time)
  // A posed bind wins over an earlier mathematical crossing: the impact frame
  // holds the current blade surfaces still while the sparks leave them.
  if (bestGap <= .018 ** 2) return out.lerpVectors(onDefender, onIncoming, .5)
  for (let t = .75; t >= 0 && bestGap > 1e-8; t -= .25) {
    const gap = edgeGap(defender, incoming, t)
    if (gap < bestGap) { bestGap = gap; time = t }
  }
  for (let step = .125; step >= 1 / 128 && bestGap > 1e-8; step *= .5) {
    const center = time
    for (let sign = -1; sign <= 1; sign += 2) {
      const t = center + sign * step
      if (t < 0 || t > 1) continue
      const gap = edgeGap(defender, incoming, t)
      if (gap < bestGap) { bestGap = gap; time = t }
    }
  }
  // Wider misses from the gameplay capsule stay pinned to the defending steel.
  if (bestGap <= .06 ** 2) {
    edgeGap(defender, incoming, time)
    out.lerpVectors(onDefender, onIncoming, .5)
  }
  return out
}

type SwordIntent = {
  sheathed?: boolean
  holdGuard?: boolean
  stepping?: boolean
  guardDelay?: number
  finisher?: boolean
  primaryHeld?: boolean
}
export class Sword {
  private executing = false
  constructor(readonly module: WeaponModuleSpec = getWeaponModule('katana')) {}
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
  private strikeHold = 0
  private chargedThisHold = false
  guardOpened = false
  started = false
  get window() { return TUNE.combat.guardWindow }
  drive = 0
  get move() { return this.stage }
  get iai() { return this.stage === IAI_STAGE || this.stage === AIR_IAI_STAGE }
  get guardPhase() {
    return clamp((this.guardAge + TUNE.step) / this.module.combatActions.guard.duration, 0, 1)
  }
  reset() {
    Object.assign(this, {
      stage: -1,
      executing: false,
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
      strikeHold: 0,
      chargedThisHold: false,
      guardOpened: false,
      started: false,
    })
    this.seen.clear()
  }
  get actionId() {
    return this.executing && this.stage === 3 ? 'execution' : this.module.stageActions[Math.max(0, this.stage)]
  }
  get spec() { return this.module.combatActions[this.actionId] }
  get phase() { return this.stage < 0 ? 0 : this.time / this.spec.duration }
  get active() { return this.stage >= 0 && withinWindow(this.spec.windows.activeHit, this.phase) }
  get trailActive() { return this.stage >= 0 && withinWindow(this.spec.windows.trailActive, this.phase) }
  get canCounter() {
    return this.stage < 0 && this.counterLeft > 0 && this.stun === 0
  }
  get pendingGuard() {
    return this.guardBuffer > 0
  }
  get canDefend() {
    if (this.stage < 0) return true
    const windows = this.spec.windows
    const window = this.seen.size && windows.dodgeParryCancelOnHit !== undefined
      ? windows.dodgeParryCancelOnHit : windows.dodgeParryCancel
    return withinWindow(window, Math.min(1, this.phase))
  }
  get canFinish() {
    return this.stun === 0 && (this.stage < 0 || this.canDefend &&
      (this.seen.size > 0 || this.phase >= (this.spec.windows.activeHit?.[1] ?? 1)))
  }
  get canStep() {
    return this.canDefend && this.stun <= TUNE.combat.stagger - TUNE.dodge.hitstunLock + 1e-9
  }
  cut(s: number, execution = false) {
    this.executing = execution
    this.stage = s
    this.time = 0
    this.buffer = 0
    this.seen.clear()
    this.seq++
    this.started = true
    this.lowerGuard()
  }
  tick(real: number, actorDt: number, strike: boolean, guard: boolean, intent: SwordIntent = {}) {
    this.guardOpened = this.started = false
    this.drive = 0
    if (!intent.primaryHeld) {
      this.strikeHold = 0
      this.chargedThisHold = false
    } else if (!intent.stepping && !intent.holdGuard && this.stun <= 0) {
      this.strikeHold += actorDt
    }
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
    if (strike) this.buffer = TUNE.combat.inputBuffer
    if (guard) this.guardBuffer = TUNE.combat.inputBuffer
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
      const spec = this.spec
      const from = this.phase
      this.time += actorDt
      if (actorDt > 0)
        this.drive = (rootDistanceAt(spec, this.phase) - rootDistanceAt(spec, from)) / actorDt
      const p = this.phase
      if (!intent.stepping && intent.finisher && this.stage !== 3 &&
          this.buffer > 0 && this.canFinish) {
        this.counterLeft = 0
        this.cut(3, !!intent.finisher)
      } else if (
        (this.stage < 2 || this.iai) &&
        withinWindow(this.seen.size && spec.windows.comboCancelOnHit !== undefined
          ? spec.windows.comboCancelOnHit : spec.windows.comboCancel, Math.min(1, p)) &&
        this.buffer > 0
      )
        this.cut(this.iai ? this.iaiFollowup : this.stage + 1)
      else if (p >= 1) {
        this.lastStage = this.stage === IAI_STAGE ? this.iaiFollowup - 1 : this.stage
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
        this.cut(3, !!intent.finisher)
      } else {
        const next = this.comboGrace > 0 && this.lastStage >= 0 && this.lastStage < 2
          ? this.lastStage + 1 : 0
        this.iaiFollowup = next === 1 ? 1 : 0
        this.cut(intent.sheathed ? IAI_STAGE : next)
      }
    } else if (!intent.stepping && !this.guarding && this.stage < 0 && this.stun === 0 &&
        !this.canCounter && !intent.finisher && !this.chargedThisHold &&
        this.strikeHold >= TUNE.combat.chargeHold) {
      this.chargedThisHold = true
      this.cut(CHARGED_STAGE)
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
