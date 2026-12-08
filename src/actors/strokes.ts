import { clamp } from '../core/config'
export type Knot = readonly [time:number,value:number,slope:number]
export function curve(keys:readonly Knot[], t:number) {
  let i=1
  t=clamp(t,0,1)
  while(i<keys.length-1 && t>keys[i][0]) i++
  const [a,p,v]=keys[i-1],[b,q,w]=keys[i], d=b-a,u=(t-a)/d,u2=u*u,u3=u*u2
  return (2*u3-3*u2+1)*p+(u3-2*u2+u)*d*v+(3*u2-2*u3)*q+(u3-u2)*d*w
}
const fast:Knot[]=[[0,0,-.12],[.205,-.059,0],[.28,.015,2.2],[.425,.80,3.6],[.58,1.027,.49],[.67,1.064,0],[.88,.954,-.27],[1,.938,0]]
const heavy:Knot[]=[[0,0,-.17],[.24,-.095,0],[.32,.035,2.9],[.475,.85,3.1],[.625,1.06,.32],[.70,1.072,0],[.92,.94,-.33],[1,.926,0]]
const quick:Knot[]=[[0,0,0],[.13,-.035,0],[.22,.033,1.7],[.39,.78,3.2],[.55,1.01,.62],[.66,1.055,0],[.90,.95,-.26],[1,.936,0]]
const diagonal: Knot[] = [[0,0,-.14],[.18,-.065,0],[.25,.02,2.7],[.41,.84,3.5],[.57,1.035,.39],[.71,1.079,0],[.91,.963,-.30],[1,.944,0]]
const steps:Knot[]=[[0,0,0],[.19,.025,.28],[.31,.19,2.7],[.46,.74,2.85],[.65,.96,.44],[1,1,0]]
const longStep:Knot[]=[[0,0,0],[.17,-.11,-.24],[.25,-.10,.55],[.37,.19,4.2],[.51,.81,2.32],[.71,.98,.23],[1,1,0]]
// Player-space blade orientation. Positive Z is forward. The body's heading stays under player control.
export const strokes = [
 {yaw:-1.36, span:2.95, pitch:1.01, rise:-1.53, bow:.09, step:.66, hand:.05, roll:-.53, line:fast},
 {yaw:1.51, span:-3.08, pitch:-.56, rise:1.43, bow:-.12, step:.76, hand:.12, roll:.67, line:quick},
 {yaw:-1.99, span:3.92, pitch:.31, rise:-.59, bow:.16, step:1.26, hand:.20, roll:-.64, line:heavy},
 {yaw:-1.17, span:2.66, pitch:-.48, rise:1.02, bow:.1, step:1.29, hand:.15, roll:-.41, line:quick},
 {yaw:-1.74, span:3.69, pitch:.94, rise:-1.87, bow:.15, step:1.09, hand:.17, roll:-.62, line:diagonal},
 {yaw:1.62, span:-3.34, pitch:.03, rise:.08, bow:.10, step:.79, hand:.08, roll:-.46, line:fast}
] as const
export const strokeTravel=(s:number,t:number)=>curve(strokes[s].line,t)
export const rootDistance=(s:number,t:number)=>strokes[s].step*curve(s===2?longStep:steps,t)
