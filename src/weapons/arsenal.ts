import { BufferGeometry, Float32BufferAttribute, Mesh, MeshPhysicalMaterial, TorusGeometry, CylinderGeometry, Group, Vector3 } from 'three'
import { katanaModule } from './katana'
import type { ActionClipSpec, CombatActionId, Triple, WeaponModuleSpec } from './module'
import type { Arm } from '../flow/passage'

type Kit = Exclude<Arm,'katana'>
const styles={
  reed: {name:'流萤', length:.99, width:.03, tempo:.83, power:.88, arc:.83, tint:0x73ffcb, grip:false},
  rime: {name:'霜河', length:1.27, width:.049, tempo:1.05, power:1.09, arc:1.02, tint:0x96b6ff, grip:true},
  dusk: {name:'暮烬', length:1.42, width:.098, tempo:1.31, power:1.54, arc:1.12, tint:0xff863f, grip:true},
  petal: {name:'飞星', length:.41, width:.044, tempo:.94, power:.77, arc:.49, tint:0xff82be, grip:false},
  chain: {name:'游龙', length:.62, width:.045, tempo:1.17, power:.94, arc:1.17, tint:0xe3acff, grip:false},
}
export const links = 19

// Readable even at rest. The same adjustments carry through the gait cycle.
const ready:Record<Kit,{hand:Triple;angles:Triple;bank:number}>={
  reed:{hand:[-.31,1.04,.29],angles:[-.64,.13,-.24],bank:-.09},
  rime:{hand:[-.08,1.12,.37],angles:[-.24,.49,.34],bank:.04},
  dusk:{hand:[-.20,1.26,.24],angles:[-1.54,.96,-.30],bank:.12},
  petal:{hand:[-.33,1.18,.33],angles:[-.29,.37,-.73],bank:-.14},
  chain:{hand:[-.37,.96,.23],angles:[-1.19,-.91,-.36],bank:.052},
}

// Diamond facets, with a different distal taper for each silhouette.
function facet(length:number, width:number, heavy:boolean) {
  const pos:number[]=[], uv:number[]=[], index:number[]=[]
  const section=heavy ? [[0,.58],[.07,.98],[.12,.74],[.17,.78],[.65,.93],[.79,1.07],[.91,.78],[1,.01]]
    : [[0,.73],[.065,1.17],[.17,.93],[.53,.81],[.78,.62],[.94,.39],[1,.01]]
  for (const [t,s] of section) {
    for (let i=0;i<8;i++) {
      pos.push(Math.sin(i*Math.PI/4)*width*s, Math.cos(i*Math.PI/4)*width*(i%2?.23:.37)*s, .11+(length-.11)*t)
      uv.push(i/8,t)
    }
  }
  for(let j=0;j<section.length-1;j++) for(let i=0;i<8;i++){
    const a=j*8+i,b=j*8+(i+1)%8
    index.push(a,a+8,b,b,a+8,b+8)
  }
  const geo=new BufferGeometry()
  geo.setAttribute('position',new Float32BufferAttribute(pos,3))
  geo.setAttribute('uv',new Float32BufferAttribute(uv,2))
  geo.setIndex(index); geo.computeVertexNormals()
  return geo
}
function visual(id:Kit) {
  const s=styles[id], group=new Group()
  const metal=new MeshPhysicalMaterial({name:'Moonsteel',color:0xeaf3ff,metalness:.72,roughness:.23,
    emissive:s.tint,emissiveIntensity:.28})
  const black=new MeshPhysicalMaterial({name:'Obsidian grip',color:0x3b2e29,roughness:.41,metalness:.42})
  const part=(name:string,g:BufferGeometry,m=metal)=>{
    const mesh=new Mesh(g,m)
    mesh.name=name; group.add(mesh)
    return mesh
  }
  const grip=s.grip ? .36:.25
  part('Handle',new CylinderGeometry(.024,.021,grip,12).rotateX(Math.PI/2).translate(0,0,.11-grip/2),black)
  part('Crown',new TorusGeometry(.037,.009,6,14).rotateX(Math.PI/2).translate(0,0,.1-grip))
  if (id==='chain') {
    for (let i=0;i<links;i++)
      part('Link'+i,new TorusGeometry(.027,.008,5,10).rotateY(Math.PI/2).scale(1,1,2.4))
    part('ChippedSteel',facet(.31,.07,true).translate(0,0,-.11))
  } else {
    part('ChippedSteel',facet(s.length,s.width,id==='dusk'))
    if (id==='petal') {
      for(let i=0;i<2;i++) part('Petal'+i,facet(.342,.027,false).translate(0,0,-.11).rotateY(i?-.47:.47).translate(0,0,.11))
    } else {
      part('Crossguard',new TorusGeometry(.067,.014,7,20).scale(s.grip?2.8:1.57,.63,1).translate(0,0,.107),black)
      part('Inlay',new TorusGeometry(.056,.006,6,20).scale(s.grip?2.72:1.48,.55,1).translate(0,0,.12))
    }
  }
  return {weaponMesh:group,sockets:{bladeBase:new Vector3(0,0,.11),bladeTip:new Vector3(0,0,s.length),
    offhandGripAnchor:new Vector3(0,0,-.124)}}
}
// Authored three-beat silhouettes, in actor space. Horizontal span, vertical
// travel and curvature are independent; signs match the lead foot per beat.
const phrasing:Record<Kit,{arcs:Triple[]; radius:Triple; tilt:number; lift:number; load:number}>={
  reed:{arcs:[[2.38,-.58,.08],[-1.83,1.24,-.12],[2.91,-1.42,.18]],radius:[.21,.21,.16],tilt:-.11,lift:.012,load:.69},
  rime:{arcs:[[2.83,-1.8,.16],[-3.21,.49,-.15],[1.72,-2.22,.24]],radius:[.14,.32,.12],tilt:.14,lift:.041,load:1.09},
  petal:{arcs:[[1.21,-.64,.13],[-1.39,.48,-.09],[1.09,-1.13,.12]],radius:[.22,.17,.20],tilt:-.17,lift:.03,load:.51},
  dusk:{arcs:[[1.67,-2.03,.07],[-3.11,1.17,-.07],[3.89,-.58,.24]],radius:[.18,.31,.12],tilt:.17,lift:.085,load:1.34},
  chain:{arcs:[[3.97,-.32,.13],[-4.12,.94,-.14],[4.91,-.48,.052]],radius:[.27,.19,.15],tilt:.095,lift:0,load:.89},
}
function adapt(clip:ActionClipSpec,id:Kit,action?:CombatActionId):ActionClipSpec {
  const s=styles[id], swing=clip.sweep
  const one=!s.grip
  const style=phrasing[id]
  const arc=style.arcs[action==='cut1'?0:action==='cut2'?1:action==='cut3'?2:-1]
  const pose:ActionClipSpec={...clip,keyframes:clip.keyframes.map(k=>({
    ...k,twoHandGripWeight:one ? 0 : k.twoHandGripWeight,
    bones:swing ? {...k.bones,
      Spine:[.052*style.load*Math.sin(k.t*Math.PI),style.tilt*Math.cos(k.t*Math.PI),.034*Math.sin(k.t*6.28)],
      ...(one ? {ArmL:[.28+.32*Math.sin(k.t*5),-.18,.29+.24*Math.sin(k.t*Math.PI)] as Triple,
        ForeL:[-.62+.21*Math.sin(k.t*5),.15,.09] as Triple}:{})} : k.bones,
    hilt:one ? [k.hilt[0]-.065,k.hilt[1],k.hilt[2]] : k.hilt,
  }))}
  if (!swing || !clip.damage) return pose
  const cast=id==='petal', heavy=id==='dusk', wide=id==='chain'
  const angle=arc?.[0]??swing.span*s.arc
  const rise=arc?.[1]??swing.rise*(wide ? .32 : cast ? .47 : id==='rime' ? .72 : 1)
  const bias=heavy ? -.022 : id==='reed' ? .035 : 0
  return {...pose, duration:clip.duration*s.tempo,damage:clip.damage*s.power,
    crossFade:heavy ? .11:.07,
    drive:clip.drive && {...clip.drive,load:clip.drive.load*style.load,
      hip:clip.drive.hip*s.arc,wrist:clip.drive.wrist/s.tempo},
    rootMotionCurve:clip.rootMotionCurve.map(([t,v,m])=>[t,v*(cast ? .18:wide ? .55:1),m*(cast ? .18:wide ? .55:1)]),
    sweep:{...swing, yaw:swing.yaw+(swing.span-angle)*.5,span:angle,
      rise,pitch:swing.pitch+(swing.rise-rise)*.5+bias,bow:arc?.[2]??(wide ? .024:swing.bow),
      hiltRadius:style.radius,hiltLift:style.lift+(swing.hiltLift??0),
      hand:cast ? .21:swing.hand,hiltOrigin:[one?-.125:0,heavy?1.19:1.13,.30]},
    events:clip.events.map(e=>e.kind==='hitstop'||e.kind==='cameraImpulse' ?
      {...e,magnitude:(e.magnitude??0)*(heavy?1.25:one ? .7:1)} : e),
  }
}
function moduleFor(id:Kit):WeaponModuleSpec {
  const s=styles[id], actions={...katanaModule.combatActions}, locomotion={...katanaModule.locomotionSet}
  for(const k of Object.keys(actions) as CombatActionId[]) actions[k]=adapt(actions[k],id,k)
  const stance=ready[id]
  for(const k of Object.keys(locomotion) as (keyof typeof locomotion)[]) {
    const pose=adapt(locomotion[k],id)
    locomotion[k]=!k.startsWith('drawn') ? pose : {...pose,keyframes:pose.keyframes.map(frame=>{
      const step=Math.sin(Math.PI*2*frame.t)*(k==='drawnIdle'?.12:1)
      const [x,y,z]=stance.hand,[yaw,pitch,roll]=stance.angles
      return {...frame,hilt:[x+.024*step,y+.017*step,z],bladeAngles:[yaw+.044*step,pitch-.056*step,roll],
        twoHandGripWeight:s.grip?1:0,
        bones:{...frame.bones,Spine:[.016,stance.bank,.032*step],ForeL:[s.grip?0:-.28,.1,.13]}}
    })}
  }
  return { ...katanaModule,id,name:s.name,gripMode:s.grip?'two_hand':'one_hand',buildVisuals:()=>visual(id),
    combatActions:actions,locomotionSet:locomotion,
    backCarryPose:{position:[-.08,-.16,-.025],rotation:[.67,-.16,.05]},
    ribbonStyle:{edgeColor:s.tint,hotColor:0xffdaa4,smokeColor:0x3a293f,width:id==='dusk'?1.6:1.03,
      decay:id==='reed'?3:2.18,lifetimes:katanaModule.ribbonStyle.lifetimes.map(t=>t*s.tempo)} }
}
export const arsenal=(Object.keys(styles) as Kit[]).map(moduleFor)
