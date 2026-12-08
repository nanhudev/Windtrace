import { clamp } from '../core/config'
export type Knot = readonly [time:number,value:number,slope:number]
export function curve(keys:readonly Knot[], t:number) {
  let i=1
  t=clamp(t,0,1)
  while(i<keys.length-1 && t>keys[i][0]) i++
  const [a,p,v]=keys[i-1],[b,q,w]=keys[i], d=b-a,u=(t-a)/d,u2=u*u,u3=u*u2
  return (2*u3-3*u2+1)*p+(u3-2*u2+u)*d*v+(3*u2-2*u3)*q+(u3-u2)*d*w
}
// Load through the hips, release across the body, overshoot, then soften the wrist.
const fast: Knot[] = [
  [0, 0, -.16], [.23, -.084, 0], [.25, -.061, 2.3],
  [.33, .50, 8.1], [.40, .99, 2.9], [.51, 1.077, 0], [.65, .974, -.17], [1, .931, 0],
]
const rising: Knot[] = [
  [0, 0, -.15], [.22, -.074, 0], [.25, -.038, 2.4],
  [.33, .53, 8.0], [.40, .998, 2.75], [.52, 1.069, 0], [.65, .961, -.22], [1, .938, 0],
]
const heavy: Knot[] = [
  [0, 0, -.18], [.225, -.113, 0], [.25, -.07, 2.8],
  [.34, .56, 7.9], [.40, .977, 3.2], [.52, 1.082, 0], [.65, .957, -.21], [1, .929, 0],
]
const unsheathing: Knot[] = [
  [0, 0, -.12], [.21, -.059, 0], [.29, .017, 3.2],
  [.39, .76, 5.7], [.46, 1.047, 1.4], [.55, 1.076, 0], [.70, .973, -.17], [1, .935, 0],
]
const quick:Knot[]=[[0,0,0],[.13,-.035,0],[.22,.033,1.7],[.39,.78,3.2],[.55,1.01,.62],[.66,1.055,0],[.90,.95,-.26],[1,.936,0]]
const diagonal: Knot[] = [[0,0,-.14],[.18,-.065,0],[.25,.02,2.7],[.41,.84,3.5],[.57,1.035,.39],[.71,1.079,0],[.91,.963,-.30],[1,.944,0]]
const steps: Knot[] = [
  [0, 0, 0], [.18, -.03, 0], [.25, .05, 2.0],
  [.38, .65, 4.6], [.51, .98, .72], [.61, 1.025, 0], [1, 1, 0],
]
const longStep: Knot[] = [
  [0, 0, 0], [.21, -.13, 0], [.25, -.09, 2.2],
  [.39, .59, 5.3], [.54, 1.01, .35], [.65, 1.033, 0], [1, 1, 0],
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
