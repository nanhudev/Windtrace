import * as T from 'three'
import { clamp, rng } from '../core/config'
import { groundSun } from '../render/daylight'
import type { FloraSource } from './meadow'
import { boundaryWind, groundSurface } from './terrain'
import { meadowWind } from './clouds'
import { campSites } from './chapter'

const dust=112, birds=10, airborne=64
const flakeReach=21
type Flake = { source:FloraSource; phase:number; period:number; drift:number; color:T.Color }
const flakeCell = (x:number,z:number) => (x+1024)*2048 + z

export class Air {
  private readonly rimWind={value:0}
  private readonly pos=new Float32Array((dust+birds+airborne)*3)
  private readonly colors=new Float32Array(this.pos.length)
  private readonly air=new Float32Array(this.pos.length/3*4)
  private readonly seed:Float32Array
  private readonly points: T.Points
  private readonly flight=new Map<number,Flake[]>()

  constructor(scene:T.Scene,sources:FloraSource[]) {
    const random=rng(809), geo=new T.BufferGeometry()
    this.seed=Float32Array.from({length:dust*3},random)
    const scarlet=['#ae472f','#be593b','#96634b'].map(hex=>new T.Color(hex))
    const straw=new T.Color('#eee1bb')
    for(const source of sources) {
      const key=flakeCell(Math.floor(source.position[0]/flakeReach), Math.floor(source.position[2]/flakeReach))
      const nearby=this.flight.get(key) ?? []
      for(let i=0;i<(source.petal?2:1);i++) nearby.push({
        source,phase:random()*7,period:2.3+random()*3.4,drift:.75+random()*.64,
        color:source.petal?scarlet[Math.floor(random()*scarlet.length)]:straw,
      })
      this.flight.set(key,nearby)
    }
    geo.setAttribute('position',new T.BufferAttribute(this.pos,3).setUsage(T.DynamicDrawUsage))
    geo.setAttribute('pigment',new T.BufferAttribute(this.colors,3).setUsage(T.DynamicDrawUsage))
    geo.setAttribute('airState',new T.BufferAttribute(this.air,4).setUsage(T.DynamicDrawUsage))
    const mat=new T.ShaderMaterial({
      uniforms:{rimWind:this.rimWind},
      transparent:true,
      depthWrite:false,
      vertexShader:`
        attribute vec4 airState;
        attribute vec3 pigment;
        varying vec3 ink;
        varying vec4 shape;
        varying float nearer;
        void main(){
          vec4 eye=modelViewMatrix*vec4(position,1.);
          float distanceToEye=max(1.,-eye.z);
          gl_Position=projectionMatrix*eye;
          gl_PointSize=clamp(airState.x/distanceToEye,1.,12.);
          ink=pigment;shape=airState;
          nearer=1.-smoothstep(6.,22.,distanceToEye);
        }`,
      fragmentShader:`
        uniform float rimWind;
        varying vec3 ink;
        varying vec4 shape;
        varying float nearer;
        void main(){
          vec2 p=(gl_PointCoord-.5)*2.;
          float kind=shape.y;
          if(kind<.5){
            float face=length(p*vec2(1.-rimWind*.35,1.+rimWind));
            float alpha=(1.-smoothstep(.22,.98,face))*nearer*shape.w;
            gl_FragColor=vec4(mix(ink,vec3(.55,.69,.68),rimWind*.62),alpha*.53);
          } else if(kind<1.5) {
            float a=shape.z;
            vec2 turn=vec2(cos(a),sin(a));
            vec2 leaf=vec2(dot(p,turn),dot(p,vec2(-turn.y,turn.x)));
            float profile=length(vec2(leaf.x,leaf.y*(2.4+.67*sin(a*2.))));
            float alpha=(1.-smoothstep(.76,1.,profile))*shape.w;
            gl_FragColor=vec4(ink*(.85+.2*sin(leaf.x*2.4)),alpha);
          } else {
            float feather=abs(p.y-shape.z*abs(p.x)+.24*abs(p.x));
            float alpha=(1.-smoothstep(.10,.36,feather))*(1.-smoothstep(.68,.99,abs(p.x)));
            gl_FragColor=vec4(ink,alpha*.86);
          }
        }`,
    })
    this.points=new T.Points(geo,mat)
    this.points.name='WindborneDustPetalsAndFlock'
    this.points.frustumCulled=false
    this.points.renderOrder=2
    scene.add(this.points)
  }

  update(t:number,player:T.Vector3) {
    this.rimWind.value=boundaryWind(player.x,player.z)
    const radius=Math.max(1,Math.hypot(player.x,player.z))
    const driftX=meadowWind.x*.49-player.x/radius*this.rimWind.value*2
    const driftZ=meadowWind.y*.49-player.z/radius*this.rimWind.value*2
    for(let i=0;i<dust;i++){
      const j=i*3
      const x=this.seed[j]*48+t*driftX-player.x, z=this.seed[j+2]*48+t*driftZ-player.z
      const px=player.x+(((x%48)+48)%48)-24, pz=player.z+(((z%48)+48)%48)-24
      const y=groundSurface(px,pz)+.35+this.seed[j+1]*3.5+.25*Math.sin(t*.9+j)
      const light=groundSun(px,pz)
      this.pos.set([px,y,pz],j)
      this.colors.set([.36+.53*light,.33+.35*light,.20+.19*light],j)
      this.air.set([13+this.rimWind.value*9,0,0,light],i*4)
    }
    for(let i=0;i<birds;i++){
      const a=t*.052+i*.155, j=i+dust
      const x=campSites[1].x+9+i*1.12+Math.sin(a)*8, z=campSites[1].z-i*.69+Math.cos(a)*3
      this.pos.set([x,groundSurface(campSites[1].x,campSites[1].z)+12+Math.sin(a*.8+i*.47)*1.07,z],j*3)
      this.colors.set([.070,.116,.108],j*3)
      this.air.set([228,2,.15+.47*Math.sin(t*4+i),1],j*4)
    }
    let count=dust+birds
    const cellX=Math.floor(player.x/flakeReach), cellZ=Math.floor(player.z/flakeReach)
    for(let j=cellZ-1;j<=cellZ+1;j++) for(let i=cellX-1;i<=cellX+1;i++) {
      const flakes=this.flight.get(flakeCell(i,j))
      if(!flakes || count>=dust+birds+airborne)continue
      for(const flake of flakes) {
        const [x,y,z]=flake.source.position
        const distance=Math.hypot(x-player.x,z-player.z)
        if(distance>flakeReach)continue
        const age=((t+flake.phase)%flake.period)/flake.period
        const wobble=Math.sin(age*14+flake.phase), drift=age*flake.drift*2.9
        const px=x+drift*meadowWind.x+age*wobble*.23, pz=z+drift*meadowWind.y+age*Math.cos(t*1.8+flake.phase)*.33
        const py=Math.max(groundSurface(px,pz)+.025,y+Math.sin(Math.PI*age)*flake.drift*.53-age*age*.4)
        const fade=Math.sin(Math.PI*age)*clamp((flakeReach-distance)/6,0,1)
        this.pos.set([px,py,pz],count*3)
        flake.color.toArray(this.colors,count*3)
        this.air.set([(flake.source.petal?42:31)*fade,1,age*6.8+wobble*.33,fade*.92],count*4)
        if(++count>=dust+birds+airborne)break
      }
    }
    this.points.geometry.setDrawRange(0,count)
    for(const attribute of Object.values(this.points.geometry.attributes)) attribute.needsUpdate=true
  }
}
