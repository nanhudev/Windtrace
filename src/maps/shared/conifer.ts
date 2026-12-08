import * as T from 'three'
import type { OutdoorContext } from './outdoor'
import { carved, indexed, joined, variableTube } from './sculpt'
import { random } from './terrain'

export function grove(ctx: OutdoorContext, alpine = false) {
  const { props, materials } = ctx
  const bark = materials.surface('bark', { color: alpine ? '#a6a3ab' : '#a39c88' })
  const needles = materials.surface('needle', { color: alpine ? '#456663' : '#829c66', side: T.DoubleSide })
  const ember = alpine ? needles : materials.surface('needle', { color: '#d46b39', side: T.DoubleSide })
  const frost = alpine ? materials.surface('snow', { color: '#e6efff' }) : undefined
  const variants = Array.from({ length: 3 }, (_, i) => {
    const sculpt = tree(681 + i*251, alpine, false), distant = tree(681 + i*251, alpine, true)
    props.detail(sculpt.wood,distant.wood)
    props.detail(sculpt.leaf,distant.leaf)
    if(sculpt.snow && distant.snow)props.detail(sculpt.snow,distant.snow)
    return sculpt
  })
  return (x: number,y: number,z: number,h: number,w: number,yaw: number,seed: number,autumn = false) => {
    const v=variants[seed % variants.length]
    props.add(v.wood,bark,x,y-.12,z,w,h,w,yaw,alpine ? 156 : 145)
    props.add(v.leaf,autumn ? ember : needles,x,y-.12,z,w,h,w,yaw,alpine ? 152 : 136,false)
    if(frost && v.snow)props.add(v.snow,frost,x,y-.12,z,w,h,w,yaw,149,false)
  }
}

function tree(seed: number, alpine: boolean, far: boolean) {
  const rng = random(seed)
  const wood: T.BufferGeometry[] = [], leaves: T.BufferGeometry[] = [], snow: T.BufferGeometry[] = []
  const lean=alpine ? .34 : .12, drift=(rng()-.5)*.27
  const core = new T.CatmullRomCurve3([
    new T.Vector3(0,-.027,0),new T.Vector3(-lean*.48,.23,drift*.42),
    new T.Vector3(lean*.27,.50,drift),new T.Vector3(lean*.78,.77,-drift*.31),new T.Vector3(lean,1,drift*.7),
  ])
  wood.push(variableTube(core,far?4:13,far?5:9,(t,a)=>.101*(1-t)**1.18*(1+.132*Math.sin(a*5+t*3.1))+.006))
  const branches=alpine ? 12 : 17
  if(!far)for(let i=0;i<5;i++){
    const a= i*1.256 + rng()*.53, x=Math.cos(a),z=Math.sin(a), bend=.20+rng()*.21
    const path = new T.CatmullRomCurve3([new T.Vector3(0,.077,0),new T.Vector3(x*.14,.042,z*.14),
      new T.Vector3(x*bend*.72,.012,z*bend*.65),new T.Vector3(x*bend,-.028,z*bend)])
    wood.push(variableTube(path,5,5,(t)=>.069*(1-t)**1.4+.003))
  }
  for(let i=0;i<branches;i++){
    const t=(i+.4)/branches, a=i*2.399+rng()*.42
    const from=core.getPointAt((alpine ? .32 : .39)+t*(alpine ? .61 : .587))
    const s=(1-t)**.48*(.74+rng()*.38), dir=new T.Vector3(Math.cos(a),0,Math.sin(a))
    const elbow=from.clone().addScaledVector(dir,s*.50)
    elbow.y+=alpine ? .026 : -.019
    const tip=from.clone().addScaledVector(dir,s)
    tip.y+=alpine ? -.013 : -.061-rng()*.03
    const limb=new T.CatmullRomCurve3([from,elbow,tip])
    if(!far && i%2===0)wood.push(variableTube(limb,5,5,(k)=>.033*(1-k)**1.18+.002))
    if(far && i%2)continue
    leaves.push(spray(limb,s*(alpine ? .32 : .285),far,0,alpine))
    if(!far){
      for(const wing of [-1,1]){
        const twig=limb.getPoint(.46)
        const end=tip.clone().lerp(from,.17)
        end.x+=dir.z*s*.28*wing
        end.z-=dir.x*s*.28*wing
        end.y-=.021
        leaves.push(spray(new T.LineCurve3(twig,end),s*.14,false,i+wing,alpine))
      }
    }
    if(alpine){
      const shoulder=limb.getPoint(.23), middle=limb.getPoint(.59), edge=limb.getPoint(.92)
      shoulder.y+=.014;middle.y+=.029;edge.y+=.022
      const pillow = new T.CatmullRomCurve3([shoulder,middle,edge])
      snow.push(variableTube(pillow,far?2:6,far?4:9,(k,a)=>
        (.02+s*.16)*(Math.sin(Math.PI*k)**.54)*(1+.11*Math.sin(3*a+8*k)) + .003))
      const attributes = snow[snow.length-1].attributes.position
      for(let v=0;v<attributes.count;v++) {
        const y=attributes.getY(v), k=Math.floor(v/(far?5:10))/(far?2:6), center=pillow.getPointAt(k)
        attributes.setY(v,center.y+(y-center.y)*.23)
      }
      snow[snow.length-1].computeVertexNormals()
    }
  }
  return {
    wood:carved(joined(wood),(_x,y)=>.075+.24*(1-y)),
    leaf:carved(joined(leaves),(_x,y)=>.15+.27*(1-y)),
    snow:snow.length ? carved(joined(snow),(_x,y)=>.072+.08*(1-y)) : undefined,
  }
}

function spray(limb: T.Curve<T.Vector3>, width: number, far: boolean, phase: number, alpine: boolean) {
  const vertices:number[]=[],uv:number[]=[],indices:number[]=[]
  const rings=far?3:8, columns=far?2:4
  const tangent=limb.getTangent(.6), cross=new T.Vector3(tangent.z,0,-tangent.x).normalize()
  for(let sheet=0;sheet<(far?1:2);sheet++){
    const offset=vertices.length/3
    for(let j=0;j<=rings;j++){
      const v=j/rings, p=limb.getPoint(.17+.83*v)
      for(let i=0;i<=columns;i++){
        const u=i/columns, side=u*2-1, bow=Math.sin(Math.PI*(v*.92+.06))**.71
        const amount=side*width*bow*(.93+.14*Math.sin(j*2.2+i*1.9+phase))
        const top=sheet? .24 : 1
        vertices.push(p.x+cross.x*amount*top,p.y+width*(alpine?.12:.07)-
          (sheet?.13:.065)*Math.abs(side)*bow-.022*v*v+(sheet?amount*.35:0),p.z+cross.z*amount*top)
        uv.push(u,v)
        if(j<rings && i<columns){
          const k=offset+j*(columns+1)+i,l=k+columns+1
          indices.push(k,l,k+1,l,l+1,k+1)
        }
      }
    }
  }
  return indexed(vertices,uv,indices)
}
