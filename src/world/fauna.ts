import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { height } from './terrain'
import { daylight } from '../render/daylight'

type Kind = 'birds' | 'insects' | 'deer'
const sphere = (x:number,y:number,z:number,a:number,b:number,c:number) =>
  new T.SphereGeometry(1,10,7).scale(a,b,c).translate(x,y,z)

function colored(geometry:T.BufferGeometry,tint:number,flex=0) {
  const n=geometry.getAttribute('position').count, rgb=new Float32Array(n*3), motion=new Float32Array(n)
  const color=new T.Color(tint)
  for(let i=0;i<n;i++) { color.toArray(rgb,i*3); motion[i]=flex }
  geometry.setAttribute('color',new T.BufferAttribute(rgb,3))
  geometry.setAttribute('flex',new T.BufferAttribute(motion,1))
  return geometry
}

function wings(insect:boolean) {
  return [-1,1].map(side=>{
    const m=insect?.46:.59
    const wing=new T.BufferGeometry()
    wing.setAttribute('position',new T.Float32BufferAttribute([0,0,.17,side*m,.015,.22,side*m*.92,0,-.05,side*m*.65,0,-.24,0,0,-.14],3))
    wing.setAttribute('uv',new T.Float32BufferAttribute([0,0,1,0,1,.5,.65,1,0,1],2))
    wing.setIndex(side<0?[0,2,1,0,3,2,0,4,3]:[0,1,2,0,2,3,0,3,4])
    wing.computeVertexNormals()
    return colored(wing,insect?0xf0d5ac:0xa48f69,1)
  })
}

function form(kind:Kind) {
  if(kind==='birds') return mergeGeometries([
    ...wings(false),
    colored(sphere(0,0,0,.124,.111,.23),0x80634c),
    colored(sphere(0,.062,.186,.082,.083,.092),0xaf9672),
    colored(sphere(0,.038,.268,.027,.026,.077),0x654a34),
    colored(sphere(0,.008,-.199,.094,.04,.19),0x564d42),
  ])
  if(kind==='insects') return mergeGeometries([...wings(true),colored(sphere(0,0,0,.055,.039,.23),0x66533f)])
  const parts=[
    colored(sphere(0,.66,0,.21,.22,.47),0x956747),
    colored(sphere(0,.63,.188,.18,.145,.32),0xc5a071),
    colored(sphere(0,.83,.334,.123,.265,.179),0xa27852,2),
    colored(sphere(0,1.005,.474,.103,.114,.18),0xbd996d,2),
    colored(sphere(0,.68,-.463,.083,.062,.138),0xd9bd8c),
  ]
  for(const side of [-1,1]) {
    const ear=sphere(0,0,0,.052,.132,.047).rotateZ(-side*.55).translate(side*.105,1.093,.385)
    parts.push(colored(ear,0x9a755a,2))
    for(const z of [-.282,.30]) {
      const swing=side*(z<0?1:-1)
      parts.push(colored(sphere(side*.134,.304,z,.044,.315,.049),0x8b6448,swing),
        colored(sphere(side*.134,.042,z+.014,.048,.065,.079),0x56483a,swing))
    }
  }
  return mergeGeometries(parts)
}

const faunaPose = `
  float rhythm = faunaClock * (faunaKind < .5 ? 20. : 14.) + faunaState.x;
  if (faunaKind < 1.5) {
    if (faunaState.z > .5) {
      transformed *= .63 * step(flex,.5);
    } else {
      float amplitude = faunaKind < .5 ? mix(.13,1.31,faunaState.y) : 1.15;
      float flap = sin(rhythm) * amplitude + (1. - faunaState.y) * step(faunaKind,.5) * -.77;
      transformed.y += abs(position.x) * sin(flap) * flex;
      transformed.x *= mix(1.,cos(flap),flex);
      transformed.y += .037*sin(faunaClock*4. + faunaState.x) * (1.-faunaState.y);
    }
  } else if (abs(flex) > 1.5) {
    vec3 neck = vec3(0.,.68,.28), v = transformed-neck;
    float nod = -.94 * (1.-faunaState.y) + sin(faunaClock*4.+faunaState.x)*.09;
    transformed = neck + vec3(v.x, v.y*cos(nod)+v.z*sin(nod),v.z*cos(nod)-v.y*sin(nod));
  } else {
    transformed.z += flex * max(0.,.55-position.y) * sin(rhythm*.67) * faunaState.y * .44;
    transformed.y += max(0.,.12-position.y) * faunaState.y * abs(sin(rhythm*.67));
  }
`

function batch(scene:T.Scene,kind:Kind,size:number,clock:{value:number}) {
  const g=form(kind), data=new T.InstancedBufferAttribute(new Float32Array(size*3),3)
  data.setUsage(T.DynamicDrawUsage)
  g.setAttribute('faunaState',data)
  const m=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.9})
  m.onBeforeCompile=shader=>{
    shader.uniforms.faunaClock=clock
    shader.uniforms.faunaKind={value:kind==='birds'?0:kind==='insects'?1:2}
    shader.vertexShader='uniform float faunaClock; uniform float faunaKind; attribute float flex; attribute vec3 faunaState; varying float mote;\n'+shader.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\nmote=faunaState.z;\n'+faunaPose)
    shader.fragmentShader='varying float mote;\n'+shader.fragmentShader
      .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.45,.62,.16) * mote;')
  }
  m.customProgramCacheKey=()=> 'meadow-fauna'
  daylight(m)
  const mesh=new T.InstancedMesh(g,m,size)
  mesh.name='Fauna '+kind
  mesh.frustumCulled=false
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  scene.add(mesh)
  return {mesh,data}
}

const flockSites = [[-3.1,-6.8],[-8.7,-9.2],[-15.8,-15.2],[5.5,-25.6],[11.4,-29.2]] as const
const bloomSites = [[-2.45,-4.5],[3.4,-8.6],[-8.7,-12],[-14.2,-12.9],[-16.1,-16.2],[10.2,-24.8]] as const
const deerSites = [[-8,-20,.67],[16,-21,.64],[-23,-7,.72]] as const
const spread = (i:number) => (Math.sin(i*73.029+7.18)*4237.16)%1
const smooth = (x:number) => {const n=T.MathUtils.clamp(x,0,1);return n*n*(3-2*n)}

export class Fauna {
  private clock={value:0}
  private pose=new T.Object3D()
  private flock=flockSites.map(([x,z])=>({x,z,age:Infinity,yaw:0,returnAge:0}))
  private deer=deerSites.map(([x,z,scale])=>({x,z,scale,age:Infinity,yaw:0,returnAge:0}))
  private birds
  private insects
  private animals

  constructor(scene:T.Scene) {
    this.birds=batch(scene,'birds',this.flock.length*5,this.clock)
    this.insects=batch(scene,'insects',bloomSites.length*6,this.clock)
    this.animals=batch(scene,'deer',this.deer.length,this.clock)
  }

  private place(target:ReturnType<typeof batch>, index:number, x:number,y:number,z:number,yaw:number,scale:number,energy:number,glow=0) {
    this.pose.position.set(x,y,z); this.pose.rotation.y=yaw; this.pose.scale.setScalar(scale)
    this.pose.updateMatrix()
    target.mesh.setMatrixAt(index,this.pose.matrix)
    target.data.setXYZ(index,index*2.397,energy,glow)
  }

  update(dt:number,player:T.Vector3,active:boolean) {
    this.clock.value+=Math.min(.06,dt)
    const time=this.clock.value
    this.flock.forEach((flock,group)=>{
      const distance=Math.hypot(player.x-flock.x,player.z-flock.z)
      if(active && distance<7.1 && flock.returnAge===0) {
        flock.age=0
        flock.yaw=Math.atan2(flock.x-player.x,flock.z-player.z)
        flock.returnAge=time+16
      }
      if(flock.returnAge>0 && time>flock.returnAge && distance>10) {
        flock.returnAge=0;flock.age=Infinity
      }
      flock.age+=dt
      for(let j=0;j<5;j++) {
        const index=group*5+j,u=spread(index+10),v=spread(index+31)
        const flight=Math.max(0,flock.age-j*.095), launched=Number.isFinite(flight)
        const heading=flock.yaw-Math.min(1.13,flight*.29)+(j-2)*.121
        const arc=launched?Math.min(33,flight*3.55):0
        const x=flock.x+u*1.2+Math.sin(heading)*arc,z=flock.z+v*1.35+Math.cos(heading)*arc
        const lift=launched?smooth(flight/1.05)*2.55+arc*.095+.16*Math.sin(flight*10+j):0
        this.place(this.birds,index,x,height(x,z)+.16+lift,z,launched?heading:time*.12+j*1.43,
          .27*(launched?1-smooth((flight-5.4)/1.12):1),launched?1:0)
      }
    })
    bloomSites.forEach(([x,z],group)=>{
      for(let j=0;j<6;j++) {
        const index=group*6+j,angle=time*(.62+(j%3)*.19)+index*2.397
        const xx=x+Math.cos(angle)*(1.5+spread(index+42)),zz=z+Math.sin(angle*1.23)*(1.1+spread(index+26))
        const glow=group>=3 && j>=2?1:0
        const size=glow?.23+.12*Math.sin(angle*2):.114+.025*Math.sin(angle*1.2)
        this.place(this.insects,index,xx,height(xx,zz)+.58+.4*Math.sin(angle*.74),zz,-angle,size,1,glow)
      }
    })
    this.deer.forEach((deer,i)=>{
      const distance=Math.hypot(player.x-deer.x,player.z-deer.z)
      if(active && distance<10.8 && !deer.returnAge){
        deer.age=0;deer.yaw=Math.atan2(deer.x-player.x,deer.z-player.z);deer.returnAge=time+24
      }
      if(deer.returnAge>0 && time>deer.returnAge && distance>15){deer.age=Infinity;deer.returnAge=0}
      deer.age+=dt
      const flee=Number.isFinite(deer.age), run=flee?Math.max(0,deer.age-.42):0
      const heading=(flee?deer.yaw:i*2.7)+Math.min(.46,run*.12)
      const stride=Math.min(26,run*4.4),x=deer.x+Math.sin(heading)*stride,z=deer.z+Math.cos(heading)*stride
      const jump=run>0?.25*Math.abs(Math.sin(run*7)):0
      this.place(this.animals,i,x,height(x,z)+jump,z,heading,deer.scale*(1-smooth((run-4.7)/1.2)),
        flee?1:distance<13.5?.69:0)
    })
    for(const b of [this.birds,this.insects,this.animals]) {
      b.mesh.instanceMatrix.needsUpdate=true
      b.data.needsUpdate=true
    }
  }
}
