import * as T from 'three'
import { carved, indexed, joined } from '../shared/sculpt'
import { fractal, hash, mix } from '../shared/terrain'
import type { Height } from '../shared/terrain'

export function flutedStone(shortened: boolean) {
  const rings=[-.50,-.41,-.31,-.21,.02,.23,.40,.50], faces:number[]=[], points:number[]=[],uv:number[]=[]
  const sides=32
  for (let j=0;j<rings.length;j++)for(let i=0;i<=sides;i++){
    const y=rings[j],a=i/sides*Math.PI*2
    const fault=hash(i%sides,j)*.027
    const radius=.476-(y+.50)*.046+.029*Math.cos(a*8)+fault
    const fracture=shortened?Math.cos(a)*.25+Math.sin(a*3)*.095:Math.cos(a*4)*.021
    points.push(Math.cos(a)*radius+y*.036,y+(j===7?fracture:0),Math.sin(a)*radius+y*.027)
    uv.push(i/sides,j/(rings.length-1))
    if(j>=rings.length-1||i===sides)continue
    const k=j*(sides+1)+i,l=k+sides+1
    faces.push(k,l,k+1,k+1,l,l+1)
  }
  const k=7*(sides+1)
  for(let i=1;i<sides-1;i++)faces.push(k,k+i+1,k+i)
  return carved(indexed(points,uv,faces),(_x,y)=>.11+.32*(.5-y))
}

export function crackedArch(span:number,lift:number,thick:number,depth:number) {
  const voussoirs:T.BufferGeometry[]=[]
  for(let block=0;block<17;block++){
    const shape=new T.Shape()
    const a=(block+.027)/17*Math.PI,b=(block+.965)/17*Math.PI
    const ring=[ [a,1],[(a+b)*.5,1],[b,1],[b,0],[(a+b)*.5,0],[a,0] ]
    for(const [i,[angle,outside]] of ring.entries()){
      const n=.085*(hash(block,i)-.5)
      const x=Math.cos(angle)*(span*.5+outside*thick)+n, y=Math.sin(angle)*(lift+outside*thick)+n
      if(i===0)shape.moveTo(x,y);else shape.lineTo(x,y)
    }
    shape.closePath()
    const g=new T.ExtrudeGeometry(shape,{depth:depth+(hash(13,block)-.5)*.33,
      bevelThickness:.046,bevelSize:.055,steps:1,bevelSegments:1})
    g.translate(0,0,-depth*.50)
    voussoirs.push(g)
  }
  return carved(joined(voussoirs),(_x,y)=>.10+.23*(1-y/(lift+thick)))
}

export function driftBank(h:Height,x:number,z:number,width:number,yaw:number,seed:number) {
  const rings=7,sides=30,points:number[]=[],uv:number[]=[],faces:number[]=[]
  const dx=Math.cos(yaw),dz=Math.sin(yaw),base=h(x,z)
  for(let j=0;j<=rings;j++)for(let i=0;i<=sides;i++){
    const r=j/rings,a=i/sides*Math.PI*2, body=Math.cos(a), flank=Math.sin(a)
    const wake=(.86+Math.max(0,body)*1.48)*width, ox=body*r*wake, oz=flank*r*width*.82
    const px=x+dx*ox-dz*oz,pz=z+dz*ox+dx*oz
    const ripple=fractal(ox*2.11+seed,oz*1.1-seed)
    const scoop=Math.max(0,1-r)**2.15*(.56+.18*ripple+.34*Math.max(0,body))
    points.push(px-x,h(px,pz)-base+width*scoop-.043*r**6,pz-z)
    uv.push(i/sides,r)
    if(j===rings||i===sides)continue
    const k=j*(sides+1)+i,l=k+sides+1
    faces.push(k,k+1,l,k+1,l+1,l)
  }
  return indexed(points,uv,faces)
}

export function mesa(seed:number) {
  const p:number[]=[],uv:number[]=[],faces:number[]=[],sides=37
  const shoulders=[[.98,-.47],[.91,-.27],[.84,-.18],[.70,-.13],[.67,.025],[.63,.056],[.52,.093],
    [.45,.285],[.38,.31],[.37,.431],[.27,.477],[.05,.478],[0,.478]]
  for(let j=0;j<shoulders.length;j++)for(let i=0;i<=sides;i++){
    const [radius,y]=shoulders[j], a=i/sides*Math.PI*2, x=Math.cos(a),z=Math.sin(a)
    const scar=fractal(x*4.2+seed,z*5.1-seed)
    const ledge=(1+.185*Math.cos(5*a+seed)+.06*Math.cos(a*11))*(.85+scar*.24)
    p.push(x*radius*.5*ledge-y*.28,y+mix(-.026,.032,scar)*radius,z*radius*.5*ledge+y*.08)
    uv.push(i/sides,j/shoulders.length)
    if(j===shoulders.length-1||i===sides)continue
    const k=j*(sides+1)+i,l=k+sides+1
    faces.push(k,l,k+1,k+1,l,l+1)
  }
  return carved(indexed(p,uv,faces),(_x,y)=>.12+.19*(.5-y))
}
