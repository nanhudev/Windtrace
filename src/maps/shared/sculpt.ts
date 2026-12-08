import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { clamp, hash } from './terrain'

export function indexed(vertices: number[], uv: number[], faces: number[]) {
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setIndex(faces)
  geometry.computeVertexNormals()
  return geometry
}

export function carved(geometry: T.BufferGeometry, shade: (x: number, y: number, z: number) => number) {
  const position = geometry.attributes.position
  const colors = new Float32Array(position.count * 3), occlusion = new Float32Array(position.count)
  for (let i = 0; i < position.count; i++) {
    const a = clamp(shade(position.getX(i),position.getY(i),position.getZ(i)),0,.85)
    occlusion[i] = a
    colors.set([1-a*.46,1-a*.42,1-a*.32], i*3)
  }
  geometry.setAttribute('color',new T.BufferAttribute(colors,3))
  geometry.setAttribute('sculptAO',new T.BufferAttribute(occlusion,1))
  return geometry
}

export function joined(parts: T.BufferGeometry[]) {
  const merged = mergeGeometries(parts)
  for (const part of parts) part.dispose()
  return merged
}

export function turned(profile: readonly (readonly [number, number])[], sides = 12) {
  return new T.LatheGeometry(profile.map(([radius,y]) => new T.Vector2(radius,y)),sides)
}

export function ashlar(seed = 1) {
  const rim = [[.36,.50],[-.36,.50],[-.50,.35],[-.50,-.35],[-.36,-.50],[.36,-.50],[.50,-.35],[.50,.35]]
  const rise = [-.5,-.35,.32,.5], radii = [.82,1,1,.83]
  const p: number[] = [], uv: number[] = [], index: number[] = []
  for (let y=0;y<4;y++) for (let i=0;i<8;i++) {
    const [x,z] = rim[i], grit = hash(i+seed*7,y+seed)-.5
    p.push(x*radii[y]+grit*.064,rise[y]+grit*.053,z*radii[y]-grit*.086)
    uv.push(i/8,y/3)
    if (y<3) {
      const a=y*8+i,b=y*8+(i+1)%8
      index.push(a,a+8,b,b,a+8,b+8)
    }
  }
  for (let i=1;i<7;i++) index.push(0,i,i+1,24,25+i,24+i)
  return carved(indexed(p,uv,index),(_x,y,_z)=>.26*(1-y*1.13))
}

export function variableTube(curve: T.Curve<T.Vector3>, intervals: number, sides: number, radius: (t: number, a: number) => number) {
  const frame=curve.computeFrenetFrames(intervals,false)
  const p: number[]=[],uv: number[]=[],faces: number[]=[]
  const basis=new T.Vector3()
  for(let j=0;j<=intervals;j++){
    const t=j/intervals, center=curve.getPointAt(t)
    for(let i=0;i<=sides;i++){
      const u=i/sides,a=u*Math.PI*2
      const r=Math.max(.001,radius(t,a))
      basis.copy(center).addScaledVector(frame.normals[j],Math.cos(a)*r).addScaledVector(frame.binormals[j],Math.sin(a)*r)
      p.push(basis.x,basis.y,basis.z)
      uv.push(u,t)
      if(j<intervals && i<sides){
        const k=j*(sides+1)+i,l=k+sides+1
        faces.push(k,k+1,l,k+1,l+1,l)
      }
    }
  }
  return indexed(p,uv,faces)
}

export function beamLoft(span: number, rise: number, tail: number, width: number, height: number, sections=16) {
  const profile = [[-.47,-.33],[-.50,.25],[-.34,.50],[.34,.50],[.50,.25],[.47,-.33],[.32,-.50],[-.32,-.50]]
  const vertices: number[]=[], uv: number[]=[], faces: number[]=[]
  for(let s=0;s<=sections;s++){
    const t=s/sections, x=t*2-1, flare=x**6
    for(let j=0;j<8;j++){
      const [z,y]=profile[j], b=s*8+j, next=s*8+(j+1)%8
      const bend=rise*flare + tail*x*x
      vertices.push(x*span*.5,y*height*(1-.16*flare)+bend,z*width*(1+.11*flare))
      uv.push(t*2.6,j/8)
      if(s<sections)faces.push(b,next,b+8,next,next+8,b+8)
    }
  }
  for(let i=1;i<7;i++)faces.push(0,i+1,i,sections*8,sections*8+i,sections*8+i+1)
  return carved(indexed(vertices,uv,faces),(_x,y)=>.04+.47*(1-clamp(y/height+.59)))
}
