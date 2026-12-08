import { clamp } from '../core/config'
export type Knot = readonly [time:number,value:number,slope:number]
export function curve(keys:readonly Knot[], t:number) {
  let i=1
  t=clamp(t,0,1)
  while(i<keys.length-1 && t>keys[i][0]) i++
  const [a,p,v]=keys[i-1],[b,q,w]=keys[i], d=b-a,u=(t-a)/d,u2=u*u,u3=u*u2
  return (2*u3-3*u2+1)*p+(u3-2*u2+u)*d*v+(3*u2-2*u3)*q+(u3-u2)*d*w
}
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
 {yaw:-1.36, span:2.95, pitch:1.01, rise:-1.53, bow:.09, step:.66, hand:.05, roll:-.53, line:fast},
 {yaw:1.51, span:-3.08, pitch:-.56, rise:1.43, bow:-.12, step:.80, hand:.12, roll:.67, line:rising},
 {yaw:-1.84, span:3.61, pitch:.31, rise:-.59, bow:.16, step:1.29, hand:.20, roll:-.64, line:heavy},
 {yaw:-1.17, span:2.66, pitch:-.48, rise:1.02, bow:.1, step:1.29, hand:.15, roll:-.41, line:quick},
 {yaw:-1.74, span:3.69, pitch:.94, rise:-1.87, bow:.15, step:1.09, hand:.17, roll:-.62, line:diagonal},
 {yaw:1.62, span:-3.34, pitch:.03, rise:.08, bow:.10, step:.79, hand:.08, roll:-.46, line:unsheathing},
 {yaw:-.36, span:.78, pitch:1.20, rise:-2.28, bow:.08, step:.28, hand:.15, roll:-.27, line:diagonal},
] as const
export const strokeTravel=(s:number,t:number)=>curve(strokes[s].line,t)
export const rootDistance=(s:number,t:number)=>strokes[s].step*curve(s===2?longStep:steps,t)
