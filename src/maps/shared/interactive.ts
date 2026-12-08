import * as T from 'three'
import { clamp, smooth } from './terrain'
import type { Particles } from './particles'

export interface Slash {
  origin: T.Vector3
  forward: T.Vector3
}
export function affects(slash: Slash, p: T.Vector3, reach = 3.5) {
  const dx = p.x - slash.origin.x, dz = p.z - slash.origin.z
  const d = Math.hypot(dx, dz)
  return d <= reach && Math.abs(p.y - slash.origin.y - .7) <= 2.5 &&
    (d < .5 || dx * slash.forward.x + dz * slash.forward.z > d * -.21)
}

interface Wick { p: T.Vector3; started: number; seed: number }
export class Fires {
  private readonly lights: T.PointLight[] = []
  private readonly beam: T.SpotLight
  private readonly shadowAt = new T.Vector3(Infinity,0,0)
  private shadowSource: Wick | undefined
  private readonly fires: Wick[] = []
  private readonly visible: Wick[] = []
  private readonly flames: T.InstancedMesh
  private readonly halo: T.InstancedMesh
  private readonly shape = new T.Object3D()
  private readonly clock = { value: 0 }
  private readonly radius: number
  private readonly scale: number
  private emberIn = 0

  constructor(root: T.Group, private readonly particles: Particles, readonly power: number) {
    this.radius = power >= 80 ? 12.2 : 8.1
    this.scale = power >= 80 ? 1.3 : .75
    for (let i=0;i<3;i++) {
      const point = new T.PointLight('#ff9b4a',0,this.radius,2)
      this.lights.push(point)
      root.add(point)
    }
    this.beam = new T.SpotLight('#ffc17d',0,this.radius,1.13,.84,2)
    this.beam.castShadow = true
    this.beam.shadow.mapSize.set(256,256)
    this.beam.shadow.camera.near = .13
    this.beam.shadow.radius = 2.5
    this.beam.shadow.bias = -.00023
    this.beam.shadow.normalBias = .023
    this.beam.shadow.autoUpdate = false
    root.add(this.beam,this.beam.target)
    this.flames = this.billboard(root,false)
    this.halo = this.billboard(root,true)
  }

  private billboard(root: T.Group, halo: boolean) {
    const material = new T.ShaderMaterial({
      transparent:true, depthWrite:false, side:T.DoubleSide, blending:T.AdditiveBlending,
      uniforms:{uClock:this.clock},
      vertexShader:`
        varying vec2 tex;
        varying float phase;
        uniform float uClock;
        void main(){
          tex=uv;
          vec3 p=position;
          phase=dot(instanceMatrix[3].xyz,vec3(.754,.471,.346));
          ${halo ? '' : 'p.x+=sin(uClock*13.+phase+uv.y*4.)*uv.y*uv.y*.13;'}
          gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(p,1.);
        }
      `,
      fragmentShader:`
        varying vec2 tex;
        varying float phase;
        uniform float uClock;
        void main(){
          float t=uClock;
          float tick=.87+.08*sin(t*16.+phase)+.05*sin(t*37.-phase);
          ${halo ? `
            vec2 q=tex-vec2(.5,.46);
            q.x*=mix(2.8,1.2,1.-tex.y);
            float r=length(q*vec2(2.,2.2)), glow=exp(-r*4.5);
            float beam=glow*pow(1.-abs(tex.y-.38),3.);
            vec3 color=vec3(.67,.205,.051);
            float alpha=beam*.30*tick*(1.-smoothstep(.65,.98,r));
          ` : `
            float y=tex.y, x=tex.x-.5;
            float w=(1.-y)*(.29+.052*sin(y*14.-t*5.+phase));
            float a=1.-smoothstep(w*.62,w+.038,abs(x-sin(y*8.-t*7.+phase)*y*.08));
            float b=1.-smoothstep(w*.35,w*.58+.021,abs(x+.13-y*.11+sin(y*11.+t*5.)*y*.07));
            float height=1.-smoothstep(.71,.995,y);
            float alpha=(a*.83+b*.29)*height*smoothstep(.01,.19,y)*tick;
            float core=smoothstep(.44,.91,a)*(1.-y*.68);
            vec3 color=mix(vec3(3.4,.34,.027),vec3(5.5,2.9,.88),core);
          `}
          gl_FragColor=vec4(color,alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    })
    const geometry = new T.PlaneGeometry(1,1,1,halo?1:9)
    const mesh = new T.InstancedMesh(geometry,material,32)
    mesh.count=0
    mesh.frustumCulled=false
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.renderOrder=halo?3:4
    root.add(mesh)
    return mesh
  }
  add(_root: T.Group, x: number, y: number, z: number, initial = false) {
    this.fires.push({p:new T.Vector3(x,y,z),started:initial ? 0 : Infinity,seed:x-z})
  }
  ignite(p: T.Vector3, now: number, slash?: Slash) {
    let lit=0
    for(const fire of this.fires){
      if(fire.started!==Infinity)continue
      if(slash ? affects(slash,fire.p,4.5) :
        Math.hypot(fire.p.x-p.x,fire.p.z-p.z)<2.28 && Math.abs(fire.p.y-p.y)<2.8) {
        fire.started=now
        this.particles.spray('ember',fire.p,24,'#ffc477',.18,1.22,.96,.086)
        lit++
      }
    }
    return lit
  }
  update(dt: number, time: number, camera: T.Vector3, focus = camera) {
    this.clock.value=time; this.emberIn-=dt
    this.visible.length=0
    for(const f of this.fires) if(f.started!==Infinity && f.p.distanceToSquared(camera)<80**2)this.visible.push(f)
    this.visible.sort((a,b)=>a.p.distanceToSquared(focus)-b.p.distanceToSquared(focus))
    const active = Math.min(32,this.visible.length)
    for(let i=0;i<active;i++){
      const f=this.visible[i], growth=.10+.90*smooth(0,.48,time-f.started), scale=this.scale*growth
      const facing=Math.atan2(camera.x-f.p.x,camera.z-f.p.z)
      this.shape.position.copy(f.p);this.shape.position.y+=scale*.22
      this.shape.rotation.set(0,facing,Math.sin(time*8.4+f.seed)*.11)
      this.shape.scale.set(scale*.71,scale*.67,1)
      this.shape.updateMatrix()
      this.flames.setMatrixAt(i,this.shape.matrix)
      this.shape.position.copy(f.p);this.shape.position.y-=this.scale*.49
      this.shape.rotation.set(-.16,facing,0)
      this.shape.scale.set(this.scale*2.9,this.scale*2.7,1)
      this.shape.updateMatrix()
      this.halo.setMatrixAt(i,this.shape.matrix)
      if(i<3 && f.p.distanceToSquared(focus)<26**2 && this.emberIn<=0)
        this.particles.spray('ember',f.p,3,'#ffb455',.22,.70,1.15,.060,.32,.13,.57)
    }
    this.flames.count=this.halo.count=active
    if(active)this.flames.instanceMatrix.needsUpdate=this.halo.instanceMatrix.needsUpdate=true
    if(this.emberIn<=0)this.emberIn=.17
    for(let i=0;i<this.lights.length;i++){
      const point=this.lights[i], f=this.visible[i]
      point.intensity=f ? this.power*1.57*smooth(0,.48,time-f.started)*
        (1 + .102*Math.sin(time*16.2+f.seed)+.042*Math.cos(time*31.1-f.seed)) : 0
      if(f){point.position.copy(f.p);point.position.y+=this.scale*.20}
    }
    const near=this.visible[0]
    this.beam.intensity=near ? this.lights[0].intensity*.36 : 0
    if(near && (this.shadowSource!==near || this.shadowAt.distanceToSquared(focus)>.68**2)){
      this.shadowSource=near
      this.shadowAt.copy(focus)
      this.beam.shadow.needsUpdate=true
      this.beam.position.copy(near.p);this.beam.position.y+=.065
      this.beam.target.position.copy(near.p).addScaledVector(this.shape.up,-2.2)
      this.beam.target.position.z+=.72
    }
  }
  warmth(p: T.Vector3) { return this.fires.some(f=>f.started!==Infinity && f.p.distanceToSquared(p)<23.0) }
  get count() { return this.fires.filter(f=>f.started!==Infinity).length }
}

interface Hanging {
  anchor:T.Vector3
  width:number
  length:number
  phase:number
  swing:number
  speed:number
  yaw:number
  patterned:boolean
  paper:boolean
  cols:number
  rows:number
  first:number
  indexStart:number
  indexCount:number
}
interface HangingBatch {
  items:Hanging[]
  mesh?:T.Mesh<T.BufferGeometry,T.Material>
  indices:Uint32Array
}

export class Hangings {
  private readonly items = new Map<T.Material,HangingBatch>()
  private readonly middle = new T.Vector3()
  constructor(private readonly root: T.Group) {}
  add(material: T.Material,p: T.Vector3,width:number,length:number,yaw:number,patterned=false){
    let batch=this.items.get(material)
    if(!batch) {batch={items:[],indices:new Uint32Array()};this.items.set(material,batch)}
    const paper=length<1.2 && width<.53
    const item={anchor:p.clone(),width,length,phase:p.x*.51+p.z*.21,swing:0,speed:0,yaw,patterned,paper,
      cols:paper?4:10, rows:paper?10:24, first:0,indexStart:0,indexCount:0}
    batch.items.push(item)
    return item
  }
  disturb(slash: Slash) {
    let hit=0
    for(const batch of this.items.values())for(const item of batch.items){
      this.middle.copy(item.anchor);this.middle.y-=item.length*.60
      if(!affects(slash,this.middle,4.4))continue
      item.speed+=4.3+item.length*.19;hit++
    }
    return hit
  }
  update(dt: number,t: number,p: T.Vector3,camera: T.Vector3,wind: number) {
    let contact=false
    for(const [material,batch] of this.items){
      const mesh=batch.mesh ?? this.build(material,batch)
      const geometry=mesh.geometry, indices=geometry.index!
      let issued=0
      for(const item of batch.items){
        if(item.anchor.distanceToSquared(camera)>136**2)continue
        const near=Math.hypot(p.x-item.anchor.x,p.z-item.anchor.z)<item.width*.58+.52 &&
          p.y+1.35>item.anchor.y-item.length && p.y<item.anchor.y
        if(near){item.speed+=dt*22;contact=true}
        item.speed+=(-item.swing*12-item.speed*2.6)*dt
        item.swing=clamp(item.swing+item.speed*dt,-.89,1.35)
        this.reshape(geometry,item,t,wind)
        ;(indices.array as Uint32Array).set(batch.indices.subarray(item.indexStart,item.indexStart+item.indexCount),issued)
        issued+=item.indexCount
      }
      mesh.visible=issued>0
      geometry.setDrawRange(0,issued)
      if(!issued)continue
      indices.needsUpdate=true
      geometry.attributes.position.needsUpdate=true
      geometry.computeVertexNormals()
    }
    return contact
  }
  private build(material: T.Material,batch: HangingBatch){
    const uv:number[]=[],color:number[]=[],faces:number[]=[]
    let first=0
    for(const item of batch.items){
      const {cols,rows,paper}=item
      item.first=first;item.indexStart=faces.length
      for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
        const u=i/cols,v=j/rows
        uv.push(u,v)
        const diamond=Math.abs(u-.5)*1.9+Math.abs((v*3.5)%1-.49)
        const gilt=!paper && item.patterned && (i===1 || i===cols-1 || j===1 || j===rows-4 || Math.abs(diamond-.39)<.095)
        const shade=1-.17*Math.sin(u*Math.PI)**8*(1-v)
        color.push(shade,gilt?shade*2.65:shade,gilt?shade*2.1:shade)
        if(j>=rows||i>=cols)continue
        const k=first+j*(cols+1)+i,l=k+cols+1
        faces.push(k,l,k+1,l,l+1,k+1)
      }
      item.indexCount=faces.length-item.indexStart
      first+=(cols+1)*(rows+1)
    }
    batch.indices=Uint32Array.from(faces)
    const geometry=new T.BufferGeometry()
    geometry.setAttribute('position',new T.BufferAttribute(new Float32Array(first*3),3).setUsage(T.DynamicDrawUsage))
    geometry.setAttribute('normal',new T.BufferAttribute(new Float32Array(first*3),3).setUsage(T.DynamicDrawUsage))
    geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
    geometry.setAttribute('color',new T.Float32BufferAttribute(color,3))
    geometry.setIndex(new T.BufferAttribute(batch.indices.slice(),1).setUsage(T.DynamicDrawUsage))
    const mesh=new T.Mesh(geometry,material)
    mesh.frustumCulled=false
    mesh.receiveShadow=true
    this.root.add(mesh);batch.mesh=mesh
    return mesh
  }
  private reshape(geometry: T.BufferGeometry,item: Hanging,time: number,wind: number){
    const {phase,cols,rows,width,length,swing,anchor,paper}=item
    const a=item.yaw+swing*.24,c=Math.cos(a),s=Math.sin(a),pos=geometry.attributes.position
    for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
      const u=i/cols-.50,v=j/rows
      const wave=Math.sin(time*(3.2+wind*2)+phase+v*9.9+u*3)
      const harmonic=Math.sin(time*7.1+phase*1.3+v*19-u*5)
      const lift=clamp(wind*.24+swing*.19+wave*.11,-.3,.70)
      const tear=v**9*(.047*Math.sin(u*49)+.088*Math.abs(u)+.037*Math.cos(i*17))
      const crease=paper ? Math.sin(Math.floor(v*5.3)*2.2)*width*.41 : 0
      const x=u*width*(1-.11*v)+wind*length*v*v*.29+crease
      const z=v*length*((swing+wind*.41)*.35+wave*(.085+wind*.06)+harmonic*.019)
      pos.setXYZ(item.first+j*(cols+1)+i,anchor.x+x*c+z*s,anchor.y-length*(v*(1-lift*.39)-tear),anchor.z-x*s+z*c)
    }
  }
}
export class Spring {
  angle = 0
  velocity = 0
  step(dt: number) {
    this.velocity += (-this.angle * 22 - this.velocity * 3.7) * dt
    this.angle += this.velocity * dt
    return this.angle
  }
  kick(force: number) { this.velocity = clamp(this.velocity + force, -10, 10) }
}

