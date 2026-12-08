import { AnimationAction, AnimationClip, AnimationMixer, Euler, Object3D, Quaternion, Vector3 } from 'three'
import { clamp, damp, TUNE } from '../core/config'
import { Carry } from './carry'
import { Footwork } from './footwork'
import { TravelerFabric } from './fabric'
import { solveLimb, worldRotation } from './limbs'
import { Scabbard } from './scabbard'
import { SwordMotion, strikePose, strikeTravel } from './sword-motion'
import type { Pose } from './rig'

const v=()=>new Vector3(), q=()=>new Quaternion()
const grip=v(),pole=v(),rear=v(),direction=v(),right=v()
const forward=v().set(0,0,1),zAxis=forward.clone()
const aim=q(),rollQ=q(),rootQ=q(),offset=q(),euler=new Euler()
type Joint={bone:Object3D;bind:Quaternion;last:Quaternion}
export class TravelerPose {
  readonly fabric:TravelerFabric
  private footwork:Footwork
  private joints=new Map<string,Joint>()
  private battle:AnimationAction
  private blend=0
  private inAir=0
  private locomotion=0
  private cycle=0
  private time=0
  private speedBefore=0
  private balance=0
  private height=.865
  private rightWeight=0
  private leftWeight=0
  private desiredGrip=v()
  private desiredAim=q()
  private previousPosition=v()
  private ready=false
  constructor(private root:Object3D,private n:Record<string,Object3D>,private mixer:AnimationMixer,
    private idle:AnimationAction,private run:AnimationAction,clips:AnimationClip[],
    private carry:Carry,private scabbard:Scabbard,private motion:SwordMotion) {
    this.battle=mixer.clipAction(AnimationClip.findByName(clips,'BattleStep')!).play()
    this.battle.weight=0
    for(const name of ['Pelvis','Spine','Chest','Head','ClavR','ClavL','ArmR','ArmL','ForeR','ForeL','HandR','HandL','ThighR','ThighL','ShinR','ShinL','FootR','FootL']){
      const bone=n[name]
      this.joints.set(name,{bone,bind:bone.quaternion.clone(),last:bone.quaternion.clone()})
    }
    this.footwork=new Footwork(root,n)
    this.fabric=new TravelerFabric(n)
  }
  reset(){
    this.ready=false
    this.height=.865
    this.cycle=this.blend=this.inAir=this.locomotion=this.time=this.speedBefore=this.balance=this.rightWeight=this.leftWeight=0
    for(const j of this.joints.values())j.last.copy(j.bind)
    this.footwork.reset();this.fabric.reset()
  }
  private add(name:string,x:number,y:number,z:number){
    this.n[name].quaternion.multiply(offset.setFromEuler(euler.set(x,y,z,'YXZ')))
  }
  update(dt:number,speed:number,grounded:boolean,vertical:number,pose:Pose,phase:number,stage:number,turn:number,land:number,pitchKick:number,rollKick:number){
    const n=this.n,root=this.root,m=this.motion,c=this.carry,attacking=pose==='cut',guard=pose==='guard'
    this.time+=dt
    const pos=root.position
    const meters=this.ready?Math.min(.16,Math.hypot(pos.x-this.previousPosition.x,pos.z-this.previousPosition.z)):0
    this.previousPosition.copy(pos)
    this.blend=damp(this.blend,c.state==='drawn'||c.state==='drawing'?1:0,c.state==='sheathing'?5.3:15,dt)
    this.locomotion=damp(this.locomotion,clamp(speed/7,0,1),13,dt)
    this.inAir=damp(this.inAir,grounded?0:1,grounded?22:17,dt)
    this.cycle=(this.cycle+meters/(2.55-.46*this.blend))%1
    this.balance=damp(this.balance,clamp(turn,-1.6,1.6),11,dt)
    const stance=this.blend,run=this.locomotion,air=this.inAir, stride=Math.sin(this.cycle*Math.PI*2)
    const ground=1-air,landPulse=clamp(land/.16,0,1),death=pose==='dead'?clamp(phase*1.55,0,1):0
    const gait=ground*run*(1-death)
    for(const j of this.joints.values())j.bone.quaternion.copy(j.bind)
    this.idle.weight=1-gait
    this.run.weight=gait*(1-stance);this.battle.weight=gait*stance
    this.idle.time=this.time%this.idle.getClip().duration
    this.run.time=this.cycle*this.run.getClip().duration
    this.battle.time=this.cycle*this.battle.getClip().duration
    this.mixer.update(0)
    m.step(attacking?stage:-1,phase,speed,this.balance,land,dt)
    const load=m.compression.value, lean=m.lean.value, hip=m.hip.value,shoulder=m.shoulder.value
    const guardWeight=guard?1:0, hurt=pose==='stagger'?1:0
    const guiding=c.state==='sheathing' ? Math.sin(Math.PI*c.phase)**2 : c.state==='drawing'? .75*Math.sin(Math.PI*c.phase) : 0
    const accel=clamp((speed-this.speedBefore)/Math.max(dt,.001),-62,62)
    this.speedBefore=speed
    const breath=Math.sin(this.time*2.35)
    const nextY=.861-.086*stance-.045*run-.096*load-.073*landPulse-.36*death+.008*breath*(1-run)+.021*Math.abs(stride)*gait
    this.height=damp(this.height,nextY,grounded?24:14,dt)
    n.Pelvis.position.set(.032*stride*gait+.048*hip,this.height,0)
    this.add('Pelvis',.055*run+.0018*accel-.12*landPulse,hip-.15*stance,-.10*this.balance*run)
    this.add('Spine',.07*run+lean+.11*guardWeight+.32*death,.45*shoulder+.07*stance,-.09*this.balance*run)
    this.add('Chest',.06*stance+.10*load+.49*death-.23*hurt+pitchKick,.55*shoulder+.16*stance+.52*guiding,.11*shoulder+rollKick)
    this.add('Head',-.065*run-.08*load+.28*death,-.38*(hip+shoulder),.05*this.balance-.26*rollKick)
    this.add('ClavR',0,-.15*shoulder,-.09*load)
    this.add('ClavL',0,.13*shoulder,.08*load)
    for(const [side,sign] of [['R',-1],['L',1]] as const){
      this.add('Arm'+side,.07-.12*run+.09*stance,0,sign*(.13+.07*run))
      this.add('Fore'+side,-.22-.25*run+.06*stride*sign*gait,0,0)
      this.add('Thigh'+side,air*(sign<0?-.77:.32)-death*(sign<0?.93:.70),0,sign*.06)
      this.add('Shin'+side,air*(sign<0?1.05:.60)+death*1.8,0,0)
    }
    // The mixer/metre-driven gait and additive whole-body pose share one temporal quaternion layer.
    const follow=1-Math.exp(-dt*(attacking?49:guard?45:26))
    for(const j of this.joints.values()){
      if(!this.ready)j.last.copy(j.bone.quaternion)
      else j.last.slerp(j.bone.quaternion,follow)
      j.bone.quaternion.copy(j.last)
    }
    this.footwork.step(dt,this.cycle,speed,stance,air,attacking?stage:-1,phase,death)
    const targetR=c.state==='drawing'||c.state==='drawn'?1:0
    this.rightWeight=damp(this.rightWeight,targetR,attacking||guard?60:17,dt)
    let angle=-1.15,elevation=-.59,bank=-.31
    grip.set(-.18,1.005,.32)
    if(attacking){
      const duration=stage===4?TUNE.combat.iai.duration:stage===3?TUNE.combat.counter.duration:TUNE.combat.attacks[stage].duration
      const u=strikeTravel(stage,phase-.014/duration),stroke=strikePose(stage,u)
      angle=stroke.a+m.wrist.value;elevation=stroke.elevation+.29*m.wrist.value;bank=stroke.roll
      const extension=stage===2?.13:stage===3?.10:.035
      grip.set(.20*Math.sin(angle),1.135+.30*Math.sin(elevation)-.053*load,.30+.10*Math.cos(angle)+extension*Math.sin(Math.PI*clamp(phase/.78,0,1)))
    } else if(guard){
      grip.set(-.04,1.21,.35); angle=.72+m.wrist.value;elevation=.86;bank=.78
    }
    direction.set(Math.sin(angle)*Math.cos(elevation),Math.sin(elevation),Math.cos(angle)*Math.cos(elevation))
    aim.setFromUnitVectors(forward,direction).multiply(rollQ.setFromAxisAngle(zAxis,bank))
    if(!this.ready){this.desiredAim.copy(aim);this.desiredGrip.copy(grip)}
    const bladeFollow=1-Math.exp(-(attacking?105:guard?67:19)*dt)
    this.desiredGrip.lerp(grip,bladeFollow);this.desiredAim.slerp(aim,bladeFollow)
    if(this.rightWeight>.001){
      root.localToWorld(right.copy(this.desiredGrip))
      root.localToWorld(pole.set(-.82,1.015,-.06))
      solveLimb(n.ArmR,n.ForeR,n.HandR,right,pole,this.rightWeight,root.scale.x)
      root.getWorldQuaternion(rootQ)
      worldRotation(n.HandR,aim.copy(this.desiredAim).premultiply(rootQ),this.rightWeight)
    }
    this.scabbard.update(c,dt)
    const twoHand=(guard||attacking&&stage!==4)?1:c.state==='drawn'?.92:0
    this.leftWeight=damp(this.leftWeight,twoHand,guard?62:36,dt)
    if(c.state==='drawn'||(c.state==='drawing'&&c.phase>.54)){
      n.TsukaRear.getWorldPosition(rear)
      root.localToWorld(pole.set(.79,1.02,-.055))
      solveLimb(n.ArmL,n.ForeL,n.HandL,rear,pole,this.leftWeight*(1-this.scabbard.handAtMouth),root.scale.x)
      n.Weapon.getWorldQuaternion(aim)
      worldRotation(n.HandL,aim,this.leftWeight)
    } else if(c.state==='sheathed'){
      const touch=Math.max(0,Math.cos(this.time*.68)-.76)/.24*(1-.68*run)*.72
      root.localToWorld(pole.set(.69,1,-.10))
      solveLimb(n.ArmL,n.ForeL,n.HandL,this.scabbard.mouth,pole,touch,root.scale.x)
    }
    root.updateWorldMatrix(true,true)
    this.fabric.update(dt,speed,this.balance,vertical,land,m.cloth.value,root.rotation.y,pos.x,pos.z)
    this.ready=true
  }
}
