import { Euler, Object3D, Quaternion, Vector3 } from 'three'
import { clamp } from '../core/config'
import { height } from '../world/terrain'
import { solveLimb, worldRotation } from './limbs'

const v=()=>new Vector3(), goal=v(), pole=v()
const tilt=new Euler(), rotation=new Quaternion(), rootQ=new Quaternion()
const ease=(x:number)=>{const t=clamp(x,0,1);return t*t*(3-2*t)}
export class Footwork {
  private feet=[0,1].map(()=>({at:v(),from:v(), planted:false, ready:false}))
  private lastMode=''
  constructor(private root:Object3D,private n:Record<string,Object3D>){}
  reset(){this.lastMode='';for(const f of this.feet) f.ready=false}
  step(dt:number,cycle:number,speed:number,stance:number,air:number,stage:number,phase:number,dead:number){
    const root=this.root,n=this.n, walk=clamp(speed/3,0,1),drive=stage>=0
    const mode=drive?'cut'+stage:walk>.08?'gait':'rest'
    root.getWorldQuaternion(rootQ)
    for(let i=0;i<2;i++){
      const side=i===0?-1:1,key=i===0?'R':'L',foot=this.feet[i]
      const gait=(cycle+i*.5)%1
      const lead=(i===0)!==(stage===1)
      const start=lead?.03:.44,end=lead?.39:.89
      const swing=drive?clamp((phase-start)/(end-start),0,1):clamp((gait-.38)/.62,0,1)
      const lifted=drive?phase>start&&phase<end:gait>.38&&walk>.08
      const stepZ=drive?(lead?.37:-.08):.34*walk
      const z=(i===0?.105:-.105)*stance + stepZ
      goal.set(side*(.125+.056*stance),.082,z)
      root.localToWorld(goal)
      const p=root.position
      const groundHere=height(p.x,p.z)
      const surface=Math.abs(p.y-groundHere)<.24 ? height(goal.x,goal.z)+(p.y-groundHere) : p.y
      goal.y=surface+.082*root.scale.x
      if(!foot.ready || dt===0){
        n['Foot'+key].getWorldPosition(foot.at)
        foot.from.copy(foot.at);foot.ready=true
      }
      if(mode!==this.lastMode){foot.from.copy(foot.at);foot.planted=false}
      if(lifted){
        if(foot.planted) foot.from.copy(foot.at)
        foot.planted=false
        foot.at.lerpVectors(foot.from,goal,ease(swing))
        foot.at.y+=Math.sin(Math.PI*swing)*(drive?.12:.10+.14*walk)
      } else if(mode==='rest'){
        foot.at.lerp(goal,1-Math.exp(-13*dt));foot.planted=true
      } else {
        if(!foot.planted&&swing>.9)foot.at.copy(goal)
        foot.planted=true
      }
      // The knee bends in the traveling direction. The ankle stays planted until toe-off.
      pole.set(side*.20,.43,.82);root.localToWorld(pole)
      solveLimb(n['Thigh'+key],n['Shin'+key],n['Foot'+key],foot.at,pole,(1-air)*(1-dead),root.scale.x)
      const toe=lifted?-.27*Math.sin(swing*2*Math.PI)*(drive?.55:walk):0
      rotation.setFromEuler(tilt.set(toe,0,-side*.022)).premultiply(rootQ)
      worldRotation(n['Foot'+key],rotation,(1-air)*(1-dead))
    }
    this.lastMode=mode
  }
}
