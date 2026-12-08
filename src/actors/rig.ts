import * as T from 'three'
import {GLTFLoader,type GLTF} from 'three/addons/loaders/GLTFLoader.js'
import {clamp,damp} from '../core/config'
export type Kind='traveler'|'roamer'|'beast'|'guardian'|'duelist'
export type Pose='idle'|'walk'|'cut'|'guard'|'windup'|'swing'|'stagger'|'broken'|'dead'
const library=new Map<Kind,GLTF>(),loader=new GLTFLoader()
export async function loadActors(){await Promise.all((['traveler','roamer','beast','guardian','duelist'] as Kind[]).map(async k=>library.set(k,await loader.loadAsync(import.meta.env.BASE_URL+'assets/'+k+'.glb'))))}
const down=new T.Vector3(0,-1,0),front=new T.Vector3(0,0,1),V=()=>new T.Vector3(),Q=()=>new T.Quaternion()
const A=V(),B=V(),C=V(),D=V(),E=V(),F=V(),G=V(),q1=Q(),q2=Q()
const smoother=(t:number)=>{t=clamp(t,0,1);return t*t*(3-2*t)}
// Normalized phases define silhouettes. The same evaluated weapon sockets feed combat and trails.
export function bladePose(stage:number,t:number){
 const open=stage===3?.10:.16,close=stage===3?.75:stage===2?.77:.72,u=smoother((t-open)/(close-open)),rev=stage===1
 const a=stage===2?-2.65+5.46*u:rev?1.69-3.35*u:stage===3?-1.08+2.44*u:-1.69+3.38*u
 const elevation=rev?.61-1.07*u:stage===2?-.24+.46*u:stage===3?-.55+1.03*u:.16-.22*u
 const settle=smoother((t-close)/(1-close));return {a:a+(rev?.29:-.24)*settle,elevation:elevation+.12*settle}
}
export class Rig{
 root=new T.Group();model:T.Object3D;nodes:Record<string,T.Object3D>={};mixer:T.AnimationMixer;run:T.AnimationAction;idle:T.AnimationAction
 base=V();tip=V();prevBase=V();prevTip=V();clock=0;travel=0;private cloak=0;private runBlend=0;private initialized=false;lastPose:Pose='idle'
 constructor(public kind:Kind){const f=library.get(kind)!;this.model=f.scene.clone(true);this.root.add(this.model)
  this.model.traverse(o=>{this.nodes[o.name]=o;if(o instanceof T.Mesh){o.castShadow=true;o.receiveShadow=true}})
  this.mixer=new T.AnimationMixer(this.model);this.idle=this.mixer.clipAction(T.AnimationClip.findByName(f.animations,'Idle')!).play();this.run=this.mixer.clipAction(T.AnimationClip.findByName(f.animations,'Run')!).play();this.run.weight=0
  this.root.scale.setScalar(kind==='guardian'?1.57:kind==='duelist'?1.14:kind==='beast'?1.16:kind==='roamer'?1.01:1.04)
 }
 // Two-bone reach. Hand target and blade direction are in the actor's local coordinates.
 private reach(angle:number,elevation:number,reach:number,pose:Pose){
  const n=this.nodes, upper=n.ArmR,fore=n.ForeR,hand=n.HandR
  this.root.updateWorldMatrix(true,true);upper.getWorldPosition(A)
  const guard=pose==='guard',idle=pose==='idle'||pose==='walk'
  B.set(guard?-.08:idle?-.38:Math.sin(angle)*.43,guard?1.19:idle?.87:1.22+Math.sin(elevation)*.34,guard?.44:idle?.13:Math.cos(angle)*.43+.08)
  this.root.localToWorld(B);D.subVectors(B,A);let l=D.length();D.normalize();const scale=this.root.scale.x,a=.285*scale,b=.26*scale;l=clamp(l,.06,(a+b)*.99);B.copy(A).addScaledVector(D,l)
  C.set(-.80,1.02,-.06);this.root.localToWorld(C);C.sub(A).addScaledVector(D,-C.dot(D)).normalize()
  const along=(a*a-b*b+l*l)/(2*l),side=Math.sqrt(Math.max(0,a*a-along*along));E.copy(A).addScaledVector(D,along).addScaledVector(C,side)
  const point=(joint:T.Object3D,dir:T.Vector3)=>{joint.parent!.getWorldQuaternion(q1).invert();dir.normalize().applyQuaternion(q1);joint.quaternion.setFromUnitVectors(down,dir)}
  point(upper,F.subVectors(E,A));upper.updateWorldMatrix(false,false);point(fore,F.subVectors(B,E));fore.updateWorldMatrix(false,false)
  G.set(Math.sin(angle)*Math.cos(elevation),Math.sin(elevation),Math.cos(angle)*Math.cos(elevation));this.root.getWorldQuaternion(q2);G.applyQuaternion(q2)
  hand.parent!.getWorldQuaternion(q1).invert();G.applyQuaternion(q1);hand.quaternion.setFromUnitVectors(front,G.normalize());hand.rotateZ(reach)
 }
 update(dt:number,pos:T.Vector3,yaw:number,speed:number,grounded:boolean,vertical:number,pose:Pose='idle',phase=0,stage=0,turn=0,land=0){
  this.clock+=dt;this.lastPose=pose;this.root.position.copy(pos);this.root.rotation.set(0,yaw,0);const n=this.nodes,beast=this.kind==='beast'
  this.runBlend=damp(this.runBlend,clamp(speed/(beast?5:6.8),0,1),16,dt);const w=this.runBlend*(grounded?1:.17);this.run.weight=w;this.idle.weight=1-w;this.run.timeScale=.66+speed*.095;this.mixer.update(dt)
  this.travel+=speed*dt;const stride=Math.sin(this.run.time/this.run.getClip().duration*Math.PI*2),breath=Math.sin(this.clock*2.55)
  this.model.rotation.set(0,0,0);this.model.position.set(0,0,0)
  if(beast){n.Tail.rotation.y=.21*Math.sin(this.clock*6);n.Chest.position.y=.83+Math.abs(stride)*.08*w
   if(pose==='windup'){n.Chest.rotation.x=-.26*phase;n.Head.rotation.x=.23*phase}
   else if(pose==='swing'){n.Chest.rotation.x=.18*Math.sin(phase*Math.PI);n.Head.position.z=.43+.4*Math.sin(Math.PI*phase)}
   else {n.Chest.rotation.x=0;n.Head.position.z=.43}
  }else{
   n.Pelvis.position.y=.84+Math.abs(stride)*.038*w+.011*breath*(1-w)-.07*clamp(land/.16,0,1)
   n.Pelvis.rotation.z=clamp(turn,-1,1)*.09*w;n.Pelvis.rotation.x=-.06*w
   if(!grounded){const up=clamp(vertical/8,-1,1);n.ThighR.rotation.x=-.47-.22*up;n.ThighL.rotation.x=.32-.14*up;n.ShinR.rotation.x=.85;n.ShinL.rotation.x=.46}
   let a=-1.43,e=-.40,roll=-.16;const fighting=pose==='cut'||pose==='swing'
   if(fighting){const p=bladePose(stage,phase);a=p.a;e=p.elevation;roll=.22;n.Chest.rotation.y=Math.sin(a)*.42;n.Chest.rotation.z=Math.cos(a)*.11;n.ArmL.rotation.set(-.76,.10,-.47);n.ForeL.rotation.x=-.91}
   if(pose==='windup'){const p=bladePose(stage,0);a=p.a-.12*Math.sin(phase*Math.PI);e=p.elevation+.43*(1-phase);n.Chest.rotation.y=-.36*phase;n.Chest.rotation.x=-.18*phase;n.ArmL.rotation.z=-.31}
   if(pose==='guard'){a=.74;e=.91;roll=.65;n.Chest.rotation.y=-.24;n.Chest.rotation.x=.10;n.ArmL.rotation.set(-.95,0,-.24);n.ForeL.rotation.x=-.76}
   if(pose==='broken'||pose==='stagger'){n.Chest.rotation.x=pose==='broken'?.34:-.26;n.Chest.rotation.z=.17;n.Head.rotation.x=.24}
   this.cloak=damp(this.cloak,clamp(speed/9+(grounded?0:.4)+land*2,0,1.3),6,dt);n.Cape.rotation.set(.045+this.cloak*.28,.045*Math.sin(this.clock*3)+turn*.08,.012*Math.sin(this.clock*3.4))
   n.Scarf.rotation.set(-.20+this.cloak*.37,Math.sin(this.clock*5.5+speed*.09)*.16+turn*.15,.08);n.ScarfTip.rotation.set(.19*Math.sin(this.clock*7),.26*Math.sin(this.clock*5.5-.8),.08*breath)
   this.reach(a,e,roll,pose)
  }
  if(pose==='dead'){this.model.rotation.z=smoother(phase)*1.38;this.model.position.y=-smoother(phase)*.62}
  this.prevBase.copy(this.base);this.prevTip.copy(this.tip);this.root.updateWorldMatrix(true,true);n.BladeBase.getWorldPosition(this.base);n.BladeTip.getWorldPosition(this.tip)
  if(!this.initialized){this.prevBase.copy(this.base);this.prevTip.copy(this.tip);this.initialized=true}
 }
 dispose(){this.mixer.stopAllAction();this.mixer.uncacheRoot(this.model);this.root.removeFromParent()}
}
