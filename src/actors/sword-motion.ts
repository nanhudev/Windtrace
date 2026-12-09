import { clamp } from '../core/config'
import { sampleCurve, sweepAnglesAtTravel, type ActionClipSpec, type SweepAngles } from '../weapons/module'
import { katanaActions, katanaStages } from '../weapons/katana-actions'
export { strokeTravel as strikeTravel } from './strokes'

// Public portrait/replay compatibility for older callers recording just a katana stage.
const defaultClip=(stage:number)=>katanaActions[katanaStages[stage]]
export type StrikePose = SweepAngles
export function strikePose(stage:number,u:number,out:StrikePose={a:0,elevation:0,roll:0}) {
  return sweepAnglesAtTravel(defaultClip(stage).sweep!,u,out)
}
export function strikeDuration(stage:number) { return defaultClip(stage).duration }

// Exact underdamped spring step. A fixed target gives the same result at any sample rate.
export class Spring {
  value = 0
  velocity = 0
  constructor(
    private frequency: number,
    private damping: number,
  ) {}
  step(target: number, dt: number) {
    if (dt <= 0 || (this.value === target && this.velocity === 0))
      return this.value
    const decay = this.frequency * this.damping
    const omega = Math.sqrt(this.frequency * this.frequency - decay * decay)
    const delta = this.value - target,
      aux = (this.velocity + decay * delta) / omega
    const c = Math.cos(omega * dt),
      s = Math.sin(omega * dt),
      envelope = Math.exp(-decay * dt)
    this.value = target + envelope * (delta * c + aux * s)
    this.velocity =
      envelope * (this.velocity * c - (decay * aux + omega * delta) * s)
    return this.value
  }
  reset() {
    this.value = this.velocity = 0
  }
}
export class SwordMotion {
  hip = new Spring(58, .85)
  shoulder = new Spring(47, .82)
  compression = new Spring(41, .84)
  cloth = new Spring(21, 0.57)
  wrist = new Spring(59, .66)
  readonly parryLift = new Spring(32, .83)
  lean = new Spring(24, 0.76)
  reach = 0
  deflectionAge = Infinity
  private lastSpeed = 0
  private lastTravel = 0
  private lastStage = -1
  private lastClip?: ActionClipSpec
  step(
    stage: number,
    phase: number,
    speed: number,
    turn: number,
    land: number,
    dt: number,
    action?: ActionClipSpec,
  ) {
    if (dt <= 0) return
    this.deflectionAge += dt
    const cutting = stage >= 0
    const clip = cutting ? action ?? defaultClip(stage) : undefined
    this.lastClip = clip
    const side = Math.sign(clip?.sweep?.span ?? 0)
    const travel = clip?.sweep ? sampleCurve(clip.sweep.line, phase) : 0
    const lead = clip?.sweep ? sampleCurve(clip.sweep.line, phase + .032 / clip.duration) : 0
    const weight = cutting
      ? clamp((phase + .04) / .25, 0, 1) * (1 - clamp((phase - .24) / .32, 0, 1))
      : 0
    const twist = cutting ? side * (2 * lead - 1) : 0
    const acceleration = clamp((speed - this.lastSpeed) / dt, -65, 65)
    const angular =
      cutting && this.lastStage === stage
        ? clamp((travel - this.lastTravel) / dt, -9, 9) * side
        : 0
    this.hip.step(twist * (clip?.drive?.hip ?? 0), dt)
    this.shoulder.step(
      cutting ? side * (2 * travel - 1) * (clip?.drive?.shoulder ?? 0) : 0,
      dt,
    )
    this.compression.step(
      weight * (clip?.drive?.load ?? 0) + clamp(land / 0.16, 0, 1) * 0.42,
      dt,
    )
    this.cloth.step(clamp(-0.11 * angular - turn * 0.22, -0.85, 0.85), dt)
    this.wrist.step(0, dt)
    this.parryLift.step(0, dt)
    this.lean.step(weight * 0.105 + acceleration * 0.0027, dt)
    this.reach +=
      ((cutting ? 1 : 0) - this.reach) *
      (1 - Math.exp(-(cutting ? 50 : 14) * dt))
    this.lastTravel = travel
    this.lastStage = stage
    this.lastSpeed = speed
  }
  deflect() {
    // Unweight the tip at contact; the wrist finishes its lateral beat when hitstop releases.
    this.deflectionAge = 0
    this.parryLift.value = .58
    this.parryLift.velocity = 15
    this.shoulder.velocity -= 2.1
    this.cloth.velocity += 2.8
  }
  contact(stage: number, action?: ActionClipSpec) {
    const clip=action ?? (this.lastStage===stage && this.lastClip ? this.lastClip : defaultClip(stage))
    const direction=-Math.sign(clip.sweep?.span ?? 1)
    this.wrist.velocity = clamp(
      this.wrist.velocity + direction * (clip.drive?.wrist ?? 7.6),
      -12,
      12,
    )
    this.shoulder.velocity += direction * 2.7
    this.cloth.velocity -= direction * 3.6
  }
  reset() {
    for (const spring of [
      this.hip,
      this.shoulder,
      this.compression,
      this.cloth,
      this.wrist,
      this.parryLift,
      this.lean,
    ])
      spring.reset()
    this.reach = this.lastSpeed = this.lastTravel = 0
    this.lastStage = -1
    this.lastClip = undefined
    this.deflectionAge = Infinity
  }
}
