// One northbound survey. Distances and height are continuous through each pass.
export const stride=172
export const roadX=(z:number)=>9*Math.sin(z*.035)+5*Math.sin(z*.064)
export function campAt(stage:number) {
  const z=-stride*(stage+1)
  return {x:roadX(z)+1.6,z}
}
export function blendAt(z:number) {
  const d=-z/stride-.5, f=Math.max(0,Math.min(1,(d-Math.floor(d)-.34)/.32))
  return Math.max(0,Math.min(4,Math.floor(d)+f*f*(3-2*f)))
}
const coast=(x:number,z:number)=>Math.sin(x*.19+z*.041)*Math.cos(z*.13-x*.21)
export function roadHeight(x:number,z:number) {
  const d=Math.abs(x-roadX(z)), edge=Math.max(0,d-9)
  // Cut a flat resting place into each pass. Match the original elevation
  // and tangent again at 25 m so the controller never catches a step.
  const pass=Math.round(-z/stride), dz=z+pass*stride
  let noiseScale=1
  if(pass>=1 && pass<=4 && Math.abs(dz)<25) {
    const u=Math.max(0,(Math.abs(dz)-4)/21)
    z=-pass*stride+Math.sign(dz)*u*u*(54-29*u)
    noiseScale=u*u*(3-2*u)
  }
  const uphill=Math.max(0,Math.min(1,(-z-442)/190))
  const downhill=Math.max(0,Math.min(1,(-z-656)/146))
  const crown=51*(uphill*uphill*(3-2*uphill)-downhill*downhill*(3-2*downhill))
  const hill=4.1*Math.cos(z*.036)+1.65*Math.cos(z*.061)
  return hill+crown+.16*noiseScale*coast(x,z)+Math.min(1,edge*.07)*(2.5*coast(x*.44,z*.76)+.08*edge)
    + Math.max(0,d-31)*(.36+.28*coast(x*.3,z*.44))
}
