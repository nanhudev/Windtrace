import { clamp } from '../core/config'

// Each key specifies normalized time, angular travel, and its tangent per unit time.
// Negative travel stores anticipation. Values above one carry the hand beyond the cut.
type Key = readonly [time: number, travel: number, tangent: number]
const strikes: {
  keys: Key[]
  start: number
  arc: number
  low: number
  lift: number
  bow: number
}[] = [
  {
    start: -1.51,
    arc: 3.39,
    low: 0.13,
    lift: -0.21,
    bow: 0.18,
    keys: [
      [0, 0, -0.28],
      [0.13, -0.047, 0],
      [0.23, 0.018, 1.34],
      [0.47, 0.69, 2.51],
      [0.67, 0.993, 0.74],
      [0.79, 1.066, 0],
      [0.95, 0.966, -0.43],
      [1, 0.956, 0],
    ],
  },
  {
    start: 1.58,
    arc: -3.48,
    low: 0.66,
    lift: -1.08,
    bow: 0.21,
    keys: [
      [0, 0, -0.34],
      [0.15, -0.068, 0],
      [0.27, 0.035, 1.7],
      [0.5, 0.75, 2.34],
      [0.72, 1.015, 0.62],
      [0.81, 1.06, 0],
      [0.95, 0.965, -0.46],
      [1, 0.954, 0],
    ],
  },
  {
    start: -1.95,
    arc: 5.92,
    low: -0.31,
    lift: 0.54,
    bow: 0.21,
    keys: [
      [0, 0, -0.14],
      [0.145, -0.042, 0],
      [0.26, 0.022, 1.03],
      [0.51, 0.55, 2.71],
      [0.72, 0.979, 1.05],
      [0.825, 1.061, 0],
      [0.95, 0.997, -0.52],
      [1, 0.984, 0],
    ],
  },
  {
    start: -1.12,
    arc: 2.45,
    low: -0.54,
    lift: 1.02,
    bow: 0.1,
    keys: [
      [0, 0, -0.14],
      [0.075, -0.017, 0],
      [0.16, 0.05, 1.76],
      [0.42, 0.77, 2.05],
      [0.67, 1, 0.57],
      [0.76, 1.045, 0],
      [0.94, 0.96, -0.28],
      [1, 0.951, 0],
    ],
  },
  {
    start: -1.36,
    arc: 2.92,
    low: 0.98,
    lift: -2.12,
    bow: 0.08,
    keys: [
      [0, 0, -0.32],
      [0.12, -0.048, 0],
      [0.215, 0.018, 1.68],
      [0.4, 0.63, 2.95],
      [0.62, 1.018, 0.54],
      [0.775, 1.074, 0],
      [0.935, 0.963, -0.6],
      [1, 0.941, 0],
    ],
  },
]
export function strikeTravel(stage: number, phase: number) {
  const keys = strikes[stage].keys
  const t = clamp(phase, 0, 1)
  let i = 1
  while (i < keys.length - 1 && t > keys[i][0]) i++
  const [a, p, v] = keys[i - 1],
    [b, q, w] = keys[i]
  const span = b - a,
    u = (t - a) / span,
    u2 = u * u,
    u3 = u2 * u
  return (
    (2 * u3 - 3 * u2 + 1) * p +
    (u3 - 2 * u2 + u) * span * v +
    (3 * u2 - 2 * u3) * q +
    (u3 - u2) * span * w
  )
}
export function strikePose(stage: number, u: number) {
  const s = strikes[stage]
  return {
    a: s.start + s.arc * u,
    elevation: s.low + s.lift * u + s.bow * Math.sin(Math.PI * u),
    roll:
      (stage === 1 ? -1 : 1) *
      (-0.5 + 1.27 * u + 0.22 * Math.sin(2 * Math.PI * u)),
  }
}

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
  hip = new Spring(47, 0.82)
  shoulder = new Spring(42, 0.73)
  compression = new Spring(35, 0.77)
  cloth = new Spring(21, 0.57)
  wrist = new Spring(54, 0.53)
  lean = new Spring(24, 0.76)
  reach = 0
  private lastSpeed = 0
  private lastTravel = 0
  private lastStage = -1
  step(
    stage: number,
    phase: number,
    speed: number,
    turn: number,
    land: number,
    dt: number,
  ) {
    if (dt <= 0) return
    const cutting = stage >= 0,
      side = stage === 1 ? -1 : 1
    const travel = cutting ? strikeTravel(stage, phase) : 0
    const lead = cutting ? strikeTravel(stage, phase + 0.092) : 0
    const weight = cutting
      ? Math.sin(Math.PI * clamp((phase + 0.06) / 1.16, 0, 1))
      : 0
    const twist = cutting ? side * (2 * lead - 1) : 0
    const acceleration = clamp((speed - this.lastSpeed) / dt, -65, 65)
    const angular =
      cutting && this.lastStage === stage
        ? clamp((travel - this.lastTravel) / dt, -9, 9) * side
        : 0
    this.hip.step(twist * (stage === 2 ? 0.29 : 0.46), dt)
    this.shoulder.step(
      cutting ? side * (2 * travel - 1) * (stage === 2 ? 0.38 : 0.57) : 0,
      dt,
    )
    this.compression.step(
      weight * (stage === 2 ? 1 : 0.7) + clamp(land / 0.16, 0, 1) * 0.42,
      dt,
    )
    this.cloth.step(clamp(-0.11 * angular - turn * 0.22, -0.85, 0.85), dt)
    this.wrist.step(0, dt)
    this.lean.step(weight * 0.105 + acceleration * 0.0027, dt)
    this.reach +=
      ((cutting ? 1 : 0) - this.reach) *
      (1 - Math.exp(-(cutting ? 50 : 14) * dt))
    this.lastTravel = travel
    this.lastStage = stage
    this.lastSpeed = speed
  }
  contact(stage: number) {
    const direction = stage === 1 ? 1 : -1
    this.wrist.velocity = clamp(
      this.wrist.velocity + direction * (stage >= 2 ? 10.5 : 7.6),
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
      this.lean,
    ])
      spring.reset()
    this.reach = this.lastSpeed = this.lastTravel = 0
    this.lastStage = -1
  }
}
