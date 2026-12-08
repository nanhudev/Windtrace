import * as T from 'three'
import type { OutdoorContext } from './outdoor'
import { local } from './props'
import { mix } from './terrain'
import { ashlar, turned, variableTube } from './sculpt'

export function bridge(ctx: OutdoorContext, center: T.Vector3, yaw: number, length: number, width: number,
  material: T.Material, style: 'wood' | 'stone', missing: readonly number[] = []) {
  const { props } = ctx
  const count = Math.ceil(length / (style === 'wood' ? .50 : .93)), span = length / count, deck = .17
  const side = style === 'wood' ? .16 : .22
  const planks=[ashlar(11),ashlar(17),ashlar(18)]
  const bronze=style==='wood'?ctx.materials.surface('brass'):material
  const finish=style==='wood'?ctx.materials.surface('lacquer',{color:'#ab7863'}):material
  const finial=turned([[.3,-.50],[.49,-.35],[.47,-.21],[.38,-.12],[.51,.09],[.40,.31],[.17,.50]],10)
  if (style === 'wood') {
    const vertices: number[] = [], faces: number[] = []
    const approach=1.67, bank=length*.5, extra=3
    const lower=local(center,yaw,0,0,-bank-approach), upper=local(center,yaw,0,0,bank+approach)
    const shores=[ctx.height(lower.x,lower.z)+.008,ctx.height(upper.x,upper.z)+.008]
    const landing=ctx.materials.surface('granite')
    const surface=(z:number) => {
      if (Math.abs(z)<=bank) return -((z/bank)**2)*.29
      const shore=shores[+(z>0)]-center.y
      return mix(-.29,shore,(Math.abs(z)-bank)/approach)
    }
    for (let i=-extra; i<=count+extra; i++) {
      const z=i<0 ? -bank+i*approach/extra :
        i>count ? bank+(i-count)*approach/extra : (i/count-.5)*length
      for (const edge of [-1,1]) local(center,yaw,width*.5*edge,surface(z),z).toArray(vertices,vertices.length)
      const k=(i+extra)*2
      if(i<count+extra) faces.push(k,k+2,k+1,k+1,k+2,k+3)
    }
    props.surface(vertices,faces)
    for (const sign of [-1,1]) for (let i=0; i<extra; i++) {
      const z=sign*(bank+(i+.5)*approach/extra)
      const slab=local(center,yaw,0,surface(z)-.16,z)
      props.add(planks[i],landing,slab.x,slab.y,slab.z,width,.32,approach/extra+.015,yaw,115)
    }
  }
  for (let i = 0; i < count; i++) {
    if (missing.includes(i)) continue
    const t = (i + .5) / count
    const p = local(center, yaw, 0, -deck * .5 - (2 * t - 1) ** 2 * .29, (t - .5) * length)
    props.add(planks[i%3], material, p.x, p.y, p.z, width, deck, span + .035, yaw)
    if (style === 'stone') props.box(p.x,p.y,p.z,width*.5,deck*.5,span*.52,yaw)
    if (i % (style === 'wood' ? 4 : 2) !== 0) continue
    for (const s of [-1, 1]) {
      const foot = local(p, yaw, width * .48 * s, .39, 0)
      props.add(planks[i%3],finish,foot.x,foot.y,foot.z,side,.93,side,yaw)
      if(style==='wood')props.add(finial,bronze,foot.x,foot.y+.52,foot.z,.24,.21,.24,yaw)
    }
  }
  if (!missing.length) {
    for (const s of [-1, 1]) {
      const points=Array.from({length:9},(_,i)=>{
        const t=i/8*2-1
        return new T.Vector3(s*width*.48,.70-t*t*.29,t*length*.495)
      })
      const rail=new T.CatmullRomCurve3(points)
      props.add(variableTube(rail,24,8,()=>side*.64),finish,center.x,center.y,center.z,1,1,1,yaw,180)
      for(let i=1;i<points.length;i++){
        const a=local(center,yaw,points[i-1].x,points[i-1].y,points[i-1].z)
        const b=local(center,yaw,points[i].x,points[i].y,points[i].z)
        const mid=a.clone().lerp(b,.5)
        props.box(mid.x,mid.y,mid.z,.092,.106,a.distanceTo(b)*.51,yaw)
        const foot=a.clone();foot.y-=.82
        const next=b.clone();next.y-=.82
        props.beam(foot,next,.19,.25,finish,143,planks[0])
      }
    }
  }
}

export function archGeometry(span: number, height: number, thickness: number, depth: number) {
  const shape = new T.Shape()
  const curve = (x: number, lift: number) => height * Math.sqrt(Math.max(0, 1 - (x / (span * .5)) ** 2)) + lift
  shape.moveTo(-span / 2 - thickness, -.35)
  for (let i = 0; i <= 28; i++) {
    const u = i / 28, angle = Math.PI * (1 - u)
    shape.lineTo(Math.cos(angle) * (span * .5 + thickness), Math.sin(angle) * (height + thickness))
  }
  shape.lineTo(span / 2 + thickness, -.35)
  shape.lineTo(span / 2, -.35)
  for (let i = 28; i >= 0; i--) {
    const x = mix(-span / 2, span / 2, i / 28)
    shape.lineTo(x, curve(x, 0))
  }
  shape.lineTo(-span / 2, -.35)
  shape.closePath()
  const geometry = new T.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: .075, bevelSize: .10, bevelSegments: 1 })
  geometry.translate(0, 0, -depth * .5)
  const uv = geometry.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * .29, uv.getY(i) * .29)
  return geometry
}

