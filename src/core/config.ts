export const TUNE = {
  step:1/120, maxFrame:.10,
  move:{speed:9.4, groundAccel:74, airAccel:25, brake:85, turn:18, jump:8.6, gravity:25, coyote:.095, buffer:.14},
  camera:{fov:75, distance:5.3, pitch:.285, sensitivity:.00235, minPitch:-.25, maxPitch:1.10},
  combat:{inputBuffer:.19, guardWindow:.15, guardRecovery:.48, hitstop:.035, parryStop:.075, slow:.27, slowDuration:.78, counterGrace:.88, stagger:.17, breakTime:1.25,
    attacks:[{duration:.34,open:.15,close:.70,chain:.57,guardCancel:.71,damage:23,push:.30},
             {duration:.40,open:.17,close:.72,chain:.60,guardCancel:.72,damage:27,push:.48},
             {duration:.54,open:.17,close:.76,chain:.69,guardCancel:.78,damage:38,push:1.15}],
    counter:{duration:.35,open:.10,close:.76,damage:62}},
  map:{extent:90, segments:100}, health:100
} as const
export function clamp(v:number, lo:number, hi:number){return Math.max(lo,Math.min(hi,v))}
export function approach(a:number,b:number,n:number){return a<b?Math.min(a+n,b):Math.max(a-n,b)}
export function deltaAngle(a:number,b:number){return Math.atan2(Math.sin(b-a),Math.cos(b-a))}
export function damp(a:number,b:number,rate:number,dt:number){return a+(b-a)*(1-Math.exp(-rate*dt))}
export function rng(seed:number){let s=seed>>>0;return ()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296}}
