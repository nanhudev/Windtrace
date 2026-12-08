import { BufferAttribute, DynamicDrawUsage, Matrix4, Mesh, Object3D, Vector3 } from 'three'
import { clamp } from '../core/config'

type Nodes = Record<string,Object3D>
type Proxy = {a:Vector3,b:Vector3,r:number}
type Link = {a:number,b:number,len:number,stiffness:number}
const v=()=>new Vector3()
const restPoint=v(), delta=v(), closest=v(), axis=v(), force=v()
const inverse=new Matrix4(), frameChange=new Matrix4()
const fixed=1/60
const mix=(a:number,b:number,u:number)=>a+(b-a)*u

// A small constrained lattice carries the high-resolution sculpt. The lining uses the same
// displacement as the outer silk while retaining its authored thickness and stitch normals.
class FabricPanel {
  private rest:Vector3[]=[]
  private p:Vector3[]=[]
  private old:Vector3[]=[]
  private before:Vector3[]=[]
  private links:Link[]=[]
  private lastFrame=new Matrix4()
  private started=false
  private surfaces:{mesh:Mesh; bind:Float32Array; pos:BufferAttribute; normal:BufferAttribute; flip:number}[]=[]
  private sample:{i:number;s:number;t:number}[]=[]
  private proxies:Proxy[]=Array.from({length:5},()=>({a:v(),b:v(),r:0}))
  constructor(private space:Object3D, meshes:Mesh[], private nx:number,private ny:number,
    private cols:number,private rows:number,private scarf:boolean) {
    for(const [index,mesh] of meshes.entries()) {
      mesh.geometry=mesh.geometry.clone()
      mesh.frustumCulled=false
      const pos=mesh.geometry.getAttribute('position') as BufferAttribute
      const normal=mesh.geometry.getAttribute('normal') as BufferAttribute
      pos.setUsage(DynamicDrawUsage); normal.setUsage(DynamicDrawUsage)
      this.surfaces.push({mesh,bind:Float32Array.from(pos.array),pos,normal,flip:scarf||index===1?-1:1})
    }
    const source=this.surfaces[0].pos
    for(let j=0;j<=ny;j++) for(let i=0;i<=nx;i++){
      const p=v().fromBufferAttribute(source,Math.round(j*rows/ny)*(cols+1)+Math.round(i*cols/nx))
      this.rest.push(p);this.p.push(p.clone());this.old.push(p.clone());this.before.push(p.clone())
    }
    const add=(a:number,b:number,stiffness:number)=>this.links.push({a,b,len:this.rest[a].distanceTo(this.rest[b]),stiffness})
    for(let j=0;j<=ny;j++) for(let i=0;i<=nx;i++){
      const k=j*(nx+1)+i
      if(i<nx)add(k,k+1,.91)
      if(j<ny)add(k,k+nx+1,.98)
      if(i<nx&&j<ny){add(k,k+nx+2,.55);add(k+1,k+nx+1,.55)}
      if(j<ny-1)add(k,k+2*(nx+1),.19)
      if(i<nx-1)add(k,k+2,.20)
    }
    for(let j=0;j<=rows;j++) for(let i=0;i<=cols;i++){
      const u=i*nx/cols,vv=j*ny/rows,x=Math.min(nx-1,Math.floor(u)),y=Math.min(ny-1,Math.floor(vv))
      this.sample.push({i:y*(nx+1)+x,s:u-x,t:vv-y})
    }
  }
  reset(){this.started=false}
  private colliders(n:Nodes) {
    inverse.copy(this.space.matrixWorld).invert()
    const endpoint=(node:Object3D,out:Vector3,x=0,y=0,z=0)=>
      out.set(x,y,z).applyMatrix4(node.matrixWorld).applyMatrix4(inverse)
    const [ch,r,l,sh,neck]=this.proxies
    endpoint(n.Pelvis,ch.a);endpoint(n.Chest,ch.b,0,.24,0);ch.r=.169
    endpoint(n.ThighR,r.a);endpoint(n.ShinR,r.b,0,-.21,0);r.r=.108
    endpoint(n.ThighL,l.a);endpoint(n.ShinL,l.b,0,-.21,0);l.r=.108
    endpoint(n.Sheath,sh.a,0,.104,0);endpoint(n.Sheath,sh.b,.045,-1.05,0);sh.r=.058
    endpoint(n.Head,neck.a,0,.055,-.01);endpoint(n.Head,neck.b,0,.22,-.025);neck.r=.147
  }
  step(n:Nodes,clock:number,speed:number,turn:number,vertical:number,land:number,stroke:number,windX:number,windZ:number) {
    this.space.updateWorldMatrix(true,false)
    this.colliders(n)
    frameChange.multiplyMatrices(inverse,this.lastFrame)
    if(!this.started || Math.hypot(frameChange.elements[12],frameChange.elements[13],frameChange.elements[14])>2) {
      for(let k=0;k<this.p.length;k++){this.p[k].copy(this.rest[k]);this.old[k].copy(this.rest[k])}
      frameChange.identity();this.started=true
    }
    this.lastFrame.copy(this.space.matrixWorld)
    const width=this.nx+1, run=clamp(speed/9.4,0,1.15), landing=clamp(land/.16,0,1)
    for(let k=0;k<this.p.length;k++) {
      const row=Math.floor(k/width)/this.ny, u=(k%width)/this.nx
      const p=this.p[k],o=this.old[k],r=this.rest[k]
      this.before[k].copy(p)
      if(row===0){p.copy(r);o.copy(r);continue}
      // Transport both Verlet samples when the shoulder frame turns or translates.
      p.applyMatrix4(frameChange);o.applyMatrix4(frameChange)
      const gust=Math.sin(clock*3.0+row*5.2+u*2.1)+.35*Math.sin(clock*5.2-row*7.1-u*2.8)
      const free=row*row, back=this.scarf?1:clamp(.66-r.z, .23,1)
      restPoint.copy(r)
      restPoint.x+=(.065*windX+.023*gust+.18*turn+.21*stroke)*free
      restPoint.z+=(-run*(this.scarf?.55:.82)*back+.046*windZ-.053*gust*run)*free
      restPoint.y+=(run*(this.scarf?.31:.35)*back+.11*landing-.014*clamp(vertical,-7,7))*free
      delta.subVectors(p,o).multiplyScalar(this.scarf?.926:.906)
      o.copy(p)
      force.subVectors(restPoint,p).multiplyScalar((this.scarf?32:55)+57*(1-row))
      force.y-=this.scarf?1.7:2.8
      force.x+=free*(1.9*gust+4.1*stroke)
      p.add(delta).addScaledVector(force,fixed*fixed)
    }
    for(let it=0;it<4;it++){
      for(const link of this.links){
        const a=this.p[link.a],b=this.p[link.b],wa=link.a<width?0:1,wb=link.b<width?0:1
        if(!(wa+wb))continue
        delta.subVectors(b,a)
        const len=delta.length()
        if(len<1e-6)continue
        delta.multiplyScalar(link.stiffness*(len-link.len)/(len*(wa+wb)))
        if(wa)a.add(delta)
        if(wb)b.sub(delta)
      }
      for(let k=width;k<this.p.length;k++) {
        const p=this.p[k]
        for(const c of this.proxies){
          axis.subVectors(c.b,c.a)
          const t=clamp(delta.subVectors(p,c.a).dot(axis)/Math.max(1e-7,axis.lengthSq()),0,1)
          closest.copy(c.a).addScaledVector(axis,t)
          delta.subVectors(p,closest)
          const l=delta.lengthSq()
          if(l<c.r*c.r && l>1e-10)p.copy(closest).addScaledVector(delta,c.r/Math.sqrt(l))
        }
      }
    }
  }
  present(alpha:number) {
    if(!this.started)return
    const width=this.nx+1
    const offsets=this.offsets
    for(let k=0;k<this.p.length;k++) (offsets[k]??=v()).lerpVectors(this.before[k],this.p[k],alpha).sub(this.rest[k])
    for(const f of this.surfaces){
      const p=f.pos.array as Float32Array, normals=f.normal.array as Float32Array, bind=f.bind
      for(let k=0;k<this.sample.length;k++){
        const {i,s,t}=this.sample[k],a=offsets[i],b=offsets[i+1],c=offsets[i+width],d=offsets[i+width+1],o=3*k
        p[o]=bind[o]+mix(mix(a.x,b.x,s),mix(c.x,d.x,s),t)
        p[o+1]=bind[o+1]+mix(mix(a.y,b.y,s),mix(c.y,d.y,s),t)
        p[o+2]=bind[o+2]+mix(mix(a.z,b.z,s),mix(c.z,d.z,s),t)
      }
      const stride=this.cols+1
      for(let j=0;j<=this.rows;j++) for(let i=0;i<=this.cols;i++){
        const k=j*stride+i,a=3*(k-(i?1:0)),b=3*(k+(i<this.cols?1:0)),
          c=3*(k-(j?stride:0)),d=3*(k+(j<this.rows?stride:0))
        const ux=p[b]-p[a],uy=p[b+1]-p[a+1],uz=p[b+2]-p[a+2]
        const vx=p[d]-p[c],vy=p[d+1]-p[c+1],vz=p[d+2]-p[c+2]
        const x=vy*uz-vz*uy,y=vz*ux-vx*uz,z=vx*uy-vy*ux
        const inv=f.flip/Math.max(1e-8,Math.sqrt(x*x+y*y+z*z))
        normals[3*k]=x*inv;normals[3*k+1]=y*inv;normals[3*k+2]=z*inv
      }
      f.pos.needsUpdate=f.normal.needsUpdate=true
    }
  }
  private offsets:Vector3[]=[]
  dispose(){for(const f of this.surfaces) f.mesh.geometry.dispose()}
}
export class TravelerFabric {
  private panels:FabricPanel[]
  private acc=0
  private time=0
  constructor(private n:Nodes){
    this.panels=[
      new FabricPanel(n.Cape,[n.CapeOuter as Mesh,n.CapeLining as Mesh],16,7,64,28,false),
      new FabricPanel(n.Scarf,[n.ScarfSilk as Mesh],2,12,8,36,true)
    ]
  }
  update(dt:number,speed:number,turn:number,vertical:number,land:number,stroke:number,yaw:number,x:number,z:number){
    this.acc+=Math.min(dt,.1)
    this.time+=dt
    while(this.acc+1e-9>=fixed){
      this.acc-=fixed
      const field=.62+.34*Math.sin(x*.063+z*.083+this.time*.41)
      const angle=.93+this.time*.09-yaw
      for(const p of this.panels)p.step(this.n,this.time,speed,clamp(turn,-1.5,1.5),vertical,land,stroke,Math.sin(angle)*field,Math.cos(angle)*field)
    }
  }
  present(){for(const p of this.panels)p.present(clamp(this.acc/fixed,0,1))}
  reset(){this.time=this.acc=0;for(const p of this.panels)p.reset()}
  dispose(){for(const p of this.panels)p.dispose()}
}
