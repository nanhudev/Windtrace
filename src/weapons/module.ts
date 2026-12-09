import type { Group, Vector3 } from 'three'

export const humanoidTracks = ['Pelvis','Spine','Chest','Neck','Head','ClavL','ArmL','ForeL','HandL',
  'ClavR','ArmR','ForeR','HandR','ThighL','ShinL','FootL','ThighR','ShinR','FootR'] as const
export type JointName = typeof humanoidTracks[number]
export type Triple = readonly [number, number, number]
export type Easing = 'smooth' | 'anticipate' | 'snapOut' | 'overshoot'
export type WeaponHandMode = 'sheathed' | 'right_hand' | 'reverse_grip'
export type CombatActionId = 'cut1' | 'cut2' | 'cut3' | 'counter' | 'execution' | 'charged' | 'iai' | 'airIai' |
  'guard' | 'parry' | 'draw' | 'sheath' | 'dodge'
export type LocomotionId = 'sheathedIdle' | 'sheathedWalk' | 'sheathedRun' | 'sheathedSprint' | 'sheathedJump' | 'sheathedLand' |
  'drawnIdle' | 'drawnWalk' | 'drawnRun' | 'drawnSprint' | 'drawnJump' | 'drawnLand'
export interface WeaponSockets {
  bladeBase: Vector3
  bladeTip: Vector3
  offhandGripAnchor: Vector3
  offhandBlade?: { base: Vector3; tip: Vector3 }
  scabbardMouth?: Vector3
}
export interface BladeTrailStyle {
  edgeColor: number
  smokeColor: number
  hotColor: number
  width: number
  decay: number
  lifetimes: readonly number[]
}
export type CurveKnot = readonly [time: number, value: number, derivative: number]
/** Phase and derivatives are normalized; curve values are already in world metres. */
export function sampleCurve(keys: readonly CurveKnot[], phase: number) {
  if (keys.length < 2) return keys[0]?.[1] ?? 0
  const last = keys[keys.length - 1]
  if (phase <= keys[0][0]) return keys[0][1]
  if (phase >= last[0]) return last[1]
  const t = phase
  let i = 1
  while (i < keys.length - 1 && t > keys[i][0]) i++
  const [a,p,v] = keys[i-1], [b,q,w] = keys[i], d = b-a, u = (t-a)/d, u2=u*u, u3=u2*u
  return (2*u3-3*u2+1)*p+(u3-2*u2+u)*d*v+(-2*u3+3*u2)*q+(u3-u2)*d*w
}
export type PhaseWindow = readonly [start: number, end: number]
export interface ActionWindows {
  activeHit: PhaseWindow | null
  comboCancel: PhaseWindow | null
  comboCancelOnHit?: PhaseWindow | null
  dodgeParryCancel: PhaseWindow | null
  dodgeParryCancelOnHit?: PhaseWindow | null
  trailActive: PhaseWindow | null
}
export function withinWindow(window: PhaseWindow | null | undefined, phase: number) {
  return !!window && phase >= window[0] && phase <= window[1]
}
export type ActionEvent = ({
  kind: 'swish' | 'draw' | 'seat' | 'scrape' | 'footfall' | 'flick' | 'hitstop' | 'cameraImpulse'
  tag?: never
} | { kind: 'weapon'; tag: string }) & {
  t: number
  /** Contact cues arm at their key and can be delivered only by a confirmed impact. */
  on?: 'contact'
  magnitude?: number
  direction?: Triple
}
export interface ActionKeyframe {
  t: number
  /** Easing into this key. Joint rotations are local additive XYZ radians. */
  easing?: Easing
  bones?: Partial<Record<JointName, Triple>>
  pelvisOffset?: Triple
  twoHandGripWeight: number
  weaponHandMode: WeaponHandMode
  /** Actor-space right hand and sword orientation, expressed as yaw/elevation/roll (radians). */
  hilt: Triple
  bladeAngles: Triple
}
/** Sweeps longer than a half turn need a signed arc instead of shortest-path hilt slerp. */
export interface BladeSweep {
  yaw: number; span: number; pitch: number; rise: number; bow: number; roll: number
  rollSign: number; hand: number; line: readonly CurveKnot[]
  hiltOrigin: Triple
  hiltRadius: Triple
  hiltLift?: number
  delay: number
}
export type SweepAngles = { a:number; elevation:number; roll:number }
export function sweepAnglesAtTravel(sweep:BladeSweep, u:number, out:SweepAngles) {
  out.a=sweep.yaw+sweep.span*u
  out.elevation=sweep.pitch+sweep.rise*u+sweep.bow*Math.sin(Math.PI*u)
  out.roll=sweep.roll+sweep.rollSign*(1.03*u+.16*Math.sin(2*Math.PI*u))
  return out
}
export interface PlantStep {
  foot: 'L' | 'R'
  swing: PhaseWindow
  extension: number
}
export interface ActionClipSpec {
  /** Optional lower-body follow-through and individual footfalls for this cut. */
  drive?: { hip: number; shoulder: number; load: number; wrist: number }
  footwork?: readonly [PlantStep,PlantStep]
  damage?: number
  trailHand?: 'main' | 'offhand' | 'both'
  duration: number
  layer: 'upper' | 'full'
  crossFade: number
  keyframes: readonly ActionKeyframe[]
  rootMotionCurve: readonly CurveKnot[]
  windows: ActionWindows
  events: readonly ActionEvent[]
  sweep?: BladeSweep
  /** Hilt displacement in actor metres; knots use seconds since confirmed contact.
   * This follow-through can outlast the clip's transition back to locomotion. */
  hiltRecovery?: { offset: Triple; seconds: readonly CurveKnot[] }
}
export const rootDistanceAt = (clip: ActionClipSpec, phase: number) => sampleCurve(clip.rootMotionCurve, phase)
export type LocomotionPoseSet = Record<LocomotionId, ActionClipSpec>
export interface WeaponModuleSpec {
  id: string
  name: string
  gripMode: 'one_hand' | 'two_hand' | 'dual'
  /** Urgent draws may compress the manual draw timeline without duplicating pose keys. */
  quickDraw?: { attack: number; guard: number }
  /** Optional weapon-local adjustment relative to the common diagonal back carrier. */
  backCarryPose?: { position: Triple; rotation: Triple }
  buildVisuals(): { weaponMesh: Group; scabbardMesh?: Group; sockets: WeaponSockets; offhandMesh?: Group }
  locomotionSet: LocomotionPoseSet
  combatActions: Record<CombatActionId, ActionClipSpec>
  /** Stable numeric aliases for callers with an in-flight or recorded combat stage. */
  stageActions: readonly CombatActionId[]
  ribbonStyle: BladeTrailStyle
}
