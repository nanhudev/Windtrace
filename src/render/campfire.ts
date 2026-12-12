import * as T from 'three'
import type { Physics } from '../core/physics'
import { campAt } from '../world/road-profile'

const vertex = `
varying vec2 st;
void main() {
  st=uv;
  gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);
}`
const flame = `
varying vec2 st;
uniform float t;
void main() {
  float y=st.y;
  float x=(st.x-.5)*2. + y*(.19*sin(t*4.-y*8.)+.18*sin(t*2.8-y*12.));
  float tongues=sin(20.*x+t*2.+sin(8.*y-t*6.))*.079+.067*sin(t*6.-14.*y+x*9.);
  float d=abs(x)+y*.82+.14*y*y + tongues - .68;
  float core=1.-smoothstep(-.3,.06,d);
  float light=exp(-4.6*(x*x+y*y));
  float foot=smoothstep(0.,.14,y);
  vec3 c=mix(vec3(1.6,.13,.009),vec3(4.2,2.1,.44),core*(1.-y));
  gl_FragColor=vec4(c,(core+.35*light)*foot*(1.-smoothstep(.64,.97,y)));
}`

export class Campfire {
  private camera=new T.PerspectiveCamera(38,1,.06,320)
  private time={value:0}
  private key=new T.PointLight(0xff8f42,7,6,1.8)
  private ash=new T.BufferGeometry()
  private fires:T.Group[]=[]
  private near=new T.Vector3()
  private blend=0
  private offset=new T.Vector3()
  private start=new T.Vector3()
  constructor(scene:T.Scene,physics:Physics) {
    const rock=new T.DodecahedronGeometry(1)
    const basalt=new T.MeshStandardMaterial({color:0x45454a,flatShading:true})
    const stones=new T.InstancedMesh(rock,basalt,14)
    const shape=new T.Object3D()
    for(let i=0;i<14;i++) {
      const angle=i*2.39996
      shape.position.set(.43*Math.cos(angle),.047,.43*Math.sin(angle))
      shape.scale.set(.143,.084+.03*Math.cos(i),.102)
      shape.rotation.set(.09*Math.cos(i),angle,.17*Math.sin(i))
      shape.updateMatrix()
      stones.setMatrixAt(i,shape.matrix)
    }
    const bed=new T.Group()
    bed.add(stones)
    const trunk=new T.CylinderGeometry(.056,.073,.74,7)
    const wood=new T.MeshStandardMaterial({color:0x281511})
    for (let i=0;i<6;i++) {
      const log=new T.Mesh(trunk,wood)
      log.position.y=.09+.03*i
      log.rotation.set(0,i*1.33,1.39)
      bed.add(log)
    }
    const fire=new T.Mesh(new T.PlaneGeometry(1.22,1.46),new T.ShaderMaterial({
      vertexShader:vertex,fragmentShader:flame,transparent:true,depthWrite:false,
      side:T.DoubleSide,blending:T.AdditiveBlending,uniforms:{t:this.time},
    }))
    fire.position.y=.77
    fire.name='Flame'
    bed.add(fire)
    this.ash.setAttribute('position',new T.BufferAttribute(new Float32Array(66*3),3))
    const sparks=new T.Points(this.ash,new T.PointsMaterial({size:.035,color:0xff9e34,transparent:true,depthWrite:false,blending:T.AdditiveBlending}))
    sparks.frustumCulled=false
    bed.add(sparks)
    for(let stage=0;stage<4;stage++) {
      const {x,z}=campAt(stage),base=bed.clone()
      base.position.set(x,physics.height(x,z),z)
      this.fires.push(base)
      scene.add(base)
      physics.rock(x,z,.36,.38)
    }
    scene.add(this.key)
  }
  heading(p:T.Vector3) {
    return Math.atan2(this.near.x-p.x,this.near.z-p.z)-.66
  }
  view(p:T.Vector3,chase:T.PerspectiveCamera,resting:boolean,dt:number) {
    this.blend=T.MathUtils.clamp(this.blend+(resting?2.6:-3.3)*dt,0,1)
    if (!this.blend) return chase
    const aspect=chase.aspect
    const c=this.camera, f=this.near
    const dx=f.x-p.x,dz=f.z-p.z,length=Math.max(.1,Math.hypot(dx,dz))
    const a=dx/length,b=dz/length, d=5.7+Math.max(0,length-1.6)*1.6
    const offset=(aspect<1.15?0:1.19*aspect)
    const x=(p.x+f.x)*.5+a*offset,z=(p.z+f.z)*.5+b*offset
    const mix=this.blend*this.blend*(3-2*this.blend)
    this.start.copy(chase.position).sub(p)
    this.offset.set(x-b*d,p.y+1.62,z+a*d).sub(p)
    // Orbit the player rather than flying straight through the character.
    const from=Math.atan2(this.start.x,this.start.z)
    const angle=Math.atan2(this.offset.x,this.offset.z)-from
    const yaw=from+Math.atan2(Math.sin(angle),Math.cos(angle))*mix
    const r=T.MathUtils.lerp(Math.hypot(this.start.x,this.start.z),Math.hypot(this.offset.x,this.offset.z),mix)
    c.position.set(Math.sin(yaw)*r,T.MathUtils.lerp(this.start.y,this.offset.y,mix),Math.cos(yaw)*r).add(p)
    c.lookAt(x,p.y+.85,z)
    c.quaternion.slerp(chase.quaternion,1-mix)
    c.fov=T.MathUtils.lerp(chase.fov,38,mix)
    c.aspect=aspect
    c.updateProjectionMatrix()
    return c
  }
  update(t:number,p:T.Vector3,cam:T.Camera) {
    this.time.value=t
    let distance=Infinity
    for(const bed of this.fires) {
      const gap=p.distanceToSquared(bed.position)
      bed.visible=gap<100**2
      if(gap<distance){distance=gap;this.near.copy(bed.position)}
      if(bed.visible)bed.getObjectByName('Flame')!.quaternion.copy(cam.quaternion)
    }
    this.key.position.copy(this.near).y+=.72
    this.key.intensity=9.6+1.11*Math.sin(t*7.7)+.76*Math.sin(t*15.2)
    const pts=this.ash.attributes.position
    for (let i=0;i<pts.count;i++) {
      const f=(t*(.3+.09*Math.sin(i))+i*.618)%1
      pts.setXYZ(i,.23*Math.cos(i)+f*(.28+.19*Math.sin(t*2+i)),.18+f*f*2.3,.22*Math.cos(i*3))
    }
    pts.needsUpdate=true
  }
}
