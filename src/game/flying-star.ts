import * as T from 'three'
import type { Enemy } from '../actors/enemy'
import type { Physics } from '../core/physics'
import type { Sweep } from './cut-geometry'

const aim=new T.Vector3(), centre=new T.Vector3(), gap=new T.Vector3()
const north=new T.Vector3(0,0,1)

// The thrown light has its own lifetime. Changing combo stage after release
// must not overwrite the damage, direction or targets of an in-flight star.
export class FlyingStar {
  readonly root=new T.Group()
  readonly velocity=new T.Vector3()
  readonly seen=new Set<number>()
  readonly point=new T.Vector3()
  readonly sweep:Sweep={a0:new T.Vector3(),b0:new T.Vector3(),a1:new T.Vector3(),b1:new T.Vector3()}
  seq=0
  damage=0
  remaining=0
  charged=false
  iai=false
  third=false
  constructor(scene:T.Object3D) {
    const glow=new T.MeshBasicMaterial({color:new T.Color(4,1.12,2.3)})
    const trace=new T.MeshBasicMaterial({color:0xff70b7,transparent:true,opacity:.68,depthWrite:false,blending:T.AdditiveBlending})
    const star=new T.OctahedronGeometry(.108)
    const mark=new T.Mesh(star,glow)
    mark.scale.set(1.6,.72,1.8)
    const tail=new T.Mesh(new T.ConeGeometry(.069,1.28,6).rotateX(-Math.PI/2).translate(0,0,-.64),trace)
    this.root.add(mark,tail)
    this.root.visible=false
    scene.add(this.root)
  }
  launch(origin:T.Vector3,yaw:number,foes:Enemy[],target:Enemy|null,damage:number,stage:number,seq:number) {
    this.seen.clear()
    this.seq=seq;this.damage=damage;this.charged=stage===4;this.iai=stage===5||stage===6;this.third=stage===2
    this.root.position.copy(origin)
    this.root.visible=true
    this.remaining=this.charged?17:13
    this.velocity.set(Math.sin(yaw),0,Math.cos(yaw))
    let nearest=Infinity
    for (const e of foes) {
      if(e.hp<=0)continue
      aim.subVectors(e.pos,origin);aim.y+=e.spec.h*.51
      const range=aim.length(), forward=aim.normalize().dot(this.velocity)
      if (range>this.remaining || forward<(e===target ? .14 : .77))continue
      const cost=e===target ? -1 : range+7*(1-forward)
      if(cost<nearest) {nearest=cost;gap.copy(aim)}
    }
    if(nearest<Infinity)this.velocity.copy(gap)
    this.root.quaternion.setFromUnitVectors(north,this.velocity)
    this.root.scale.setScalar(this.charged?1.42:1)
  }
  clear() { this.remaining=0; this.root.visible=false }
  advance(dt:number,physics:Physics,foes:Enemy[],hit:(star:FlyingStar,e:Enemy)=>void) {
    if(this.remaining<=0 || dt<=0)return
    const step=Math.min(this.remaining,dt*(this.charged?31:24))
    const {position:p}=this.root
    if(physics.sceneryBlocked(p,this.velocity,step))return this.clear()
    const {a0,a1,b0,b1}=this.sweep
    a0.copy(p);b0.copy(p).addScaledVector(this.velocity,.12)
    p.addScaledVector(this.velocity,step);a1.copy(p);b1.copy(p).addScaledVector(this.velocity,.12)
    this.root.rotateZ(18*dt)
    this.remaining-=step
    for (const e of foes) {
      if(e.hp<=0 || this.seen.has(e.id))continue
      centre.copy(e.pos)
      centre.y=T.MathUtils.clamp(p.y,e.pos.y+.08,e.pos.y+e.spec.h)
      const along=T.MathUtils.clamp(gap.subVectors(centre,a0).dot(this.velocity),0,step)
      this.point.copy(a0).addScaledVector(this.velocity,along)
      if(this.point.distanceToSquared(centre)>(e.spec.r+.12)**2)continue
      this.seen.add(e.id)
      hit(this,e)
      if(!this.charged)return this.clear()
    }
    if(this.remaining<=0)this.clear()
  }
}
