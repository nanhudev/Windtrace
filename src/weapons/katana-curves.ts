import type { CurveKnot as Knot } from './module'
// Values are turns through the authored blade arc. Slopes are turns per normalized clip.
const fast: Knot[] = [
  [0, 0, -.24], [.18, -.062, 0], [.245, -.005, 2.4],
  [.322, .51, 10.2], [.385, .971, 2.3], [.46, 1.055, 0],
  [.585, .981, -.18], [.72, .968, 0], [1, .968, 0],
]
const rising: Knot[] = [
  [0, 0, -.21], [.19, -.072, 0], [.245, -.025, 2.1],
  [.335, .53, 9.5], [.403, .982, 1.85], [.485, 1.052, 0],
  [.62, .982, -.19], [.76, .968, 0], [1, .968, 0],
]
const heavy: Knot[] = [
  [0, 0, -.19], [.21, -.108, 0], [.25, -.062, 2.25],
  [.355, .57, 9.7], [.42, .982, 2.15], [.505, 1.076, 0],
  [.63, .977, -.2], [.76, .963, 0], [1, .963, 0],
]
const unsheathing: Knot[] = [
  [0, 0, -.15], [.21, -.044, 0], [.30, .015, 2.25],
  [.363, .48, 12.0], [.421, .981, 2.0], [.49, 1.05, 0],
  [.62, .982, -.14], [.72, .975, 0], [1, .975, 0],
]
const quick: Knot[] = [
  [0, 0, -.08], [.099, -.028, 0], [.143, .034, 2.8],
  [.245, .67, 7.9], [.32, .994, 1.0], [.406, 1.049, 0],
  [.55, .981, -.19], [.69, .966, 0], [1, .966, 0],
]
const diagonal: Knot[] = [[0,0,-.14],[.18,-.065,0],[.25,.02,2.7],[.41,.84,3.5],[.57,1.035,.39],[.71,1.079,0],[.91,.963,-.30],[1,.944,0]]
// Ground displacement comes from differences of this curve, so an early cancel
// gives only the distance the planted step has actually travelled.
const steps: Knot[] = [
  [0, 0, 0], [.145, -.022, 0], [.235, .102, 2.55],
  [.355, .63, 4.45], [.50, .977, .64], [.58, 1.012, 0], [.75, 1, 0], [1, 1, 0],
]
const longStep: Knot[] = [
  [0, 0, 0], [.185, -.114, 0], [.247, -.048, 2.4],
  [.367, .515, 5.55], [.523, .975, .86], [.602, 1.023, 0], [.78, 1, 0], [1, 1, 0],
]
// Player-space blade orientation. Positive Z is forward. The body's heading stays under player control.
export const strokes = [
 {yaw:-1.44, span:3.04, pitch:.87, rise:-1.49, bow:.12, step:.66, hand:.07, roll:-.61, line:fast},
 {yaw:1.54, span:-3.18, pitch:-.66, rise:1.54, bow:-.092, step:.80, hand:.14, roll:.74, line:rising},
 {yaw:-1.86, span:3.73, pitch:.46, rise:-.86, bow:.127, step:1.29, hand:.20, roll:-.69, line:heavy},
 {yaw:-1.34, span:2.92, pitch:-.68, rise:1.46, bow:.054, step:1.29, hand:.19, roll:-.57, line:quick},
 {yaw:-1.69, span:3.51, pitch:1.06, rise:-1.96, bow:.08, step:1.09, hand:.19, roll:-.71, line:diagonal},
 {yaw:1.69, span:-3.45, pitch:-.11, rise:.31, bow:.065, step:.79, hand:.12, roll:-.58, line:unsheathing},
 {yaw:-.52, span:1.09, pitch:1.29, rise:-2.4, bow:.035, step:.28, hand:.17, roll:-.33, line:diagonal},
] as const
export function katanaRootCurve(stage: number): Knot[] {
  const distance = strokes[stage].step
  return (stage === 2 ? longStep : steps).map(([t, y, v]) => [t, y*distance, v*distance])
}
