import { Euler, Object3D, Quaternion, Vector3 } from 'three'
import { humanoidTracks, rootDistanceAt, sampleCurve, sweepAnglesAtTravel, type ActionClipSpec, type ActionEvent, type CombatActionId,
  type Easing, type LocomotionId, type WeaponHandMode, type WeaponModuleSpec } from '../weapons/module'

const forward = new Vector3(0,0,1)
const upper = humanoidTracks.map(joint => /^(Spine|Chest|Neck|Head|Clav|Arm|Fore|Hand)/.test(joint))
const clamp01 = (v:number) => Math.min(1,Math.max(0,v))
function ease(t: number, mode: Easing = 'smooth') {
  if (mode==='snapOut') return 1 - Math.pow(1-t,3)
  if (mode==='anticipate') return t*t*(2.35*t-1.35)
  if (mode==='overshoot') return 1 + (t-1)*(t-1)*(2.15*(t-1)+1.15)
  return t*t*(3-2*t)
}

function writeAim(yaw:number, elevation:number, roll:number, out:Quaternion, axis:Vector3, twist:Quaternion) {
  const flat = Math.cos(elevation)
  axis.set(Math.sin(yaw)*flat,Math.sin(elevation),Math.cos(yaw)*flat)
  return out.setFromUnitVectors(forward,axis).multiply(twist.setFromAxisAngle(forward,roll))
}
function compile(clip:ActionClipSpec) {
  const angles = new Euler(), axis = new Vector3(), twist = new Quaternion()
  return clip.keyframes.map(key => ({
    phase:key.t, easing:key.easing, mode:key.weaponHandMode, weight:key.twoHandGripWeight, roll:key.bladeAngles[2],
    aim:writeAim(...key.bladeAngles,new Quaternion(),axis,twist),
    hilt:new Vector3(...key.hilt), offset:new Vector3(...(key.pelvisOffset ?? [0,0,0])),
    rotations:humanoidTracks.map(name=>{
      const v = key.bones?.[name]
      return v ? new Quaternion().setFromEuler(angles.set(...v,'XYZ')) : new Quaternion()
    }),
  }))
}
const prepared = new WeakMap<ActionClipSpec,ReturnType<typeof compile>>()
function frames(clip:ActionClipSpec) {
  let keys = prepared.get(clip)
  if (!keys) { keys=compile(clip); prepared.set(clip,keys) }
  return keys
}
class PoseSample {
  rotations = humanoidTracks.map(()=>new Quaternion())
  offset = new Vector3()
  hilt = new Vector3()
  aim = new Quaternion()
  roll = 0
  weight = 0
  reverse = 0
  mode: WeaponHandMode = 'sheathed'
  copy(other:PoseSample) {
    for (let i=0;i<this.rotations.length;i++) this.rotations[i].copy(other.rotations[i])
    this.offset.copy(other.offset)
    this.setHand(other)
  }
  setHand(other:PoseSample) {
    this.hilt.copy(other.hilt)
    this.aim.copy(other.aim)
    this.roll=other.roll
    this.weight=other.weight
    this.mode=other.mode
    this.reverse=other.reverse
  }
  blend(a:PoseSample,b:PoseSample,t:number) {
    for (let i=0;i<this.rotations.length;i++) this.rotations[i].slerpQuaternions(a.rotations[i],b.rotations[i],t)
    this.offset.lerpVectors(a.offset,b.offset,t)
    this.hilt.lerpVectors(a.hilt,b.hilt,t)
    this.aim.slerpQuaternions(a.aim,b.aim,t)
    this.roll=a.roll+(b.roll-a.roll)*t
    this.weight=a.weight+(b.weight-a.weight)*t
    this.mode=t<.5?a.mode:b.mode
    this.reverse=a.reverse+(b.reverse-a.reverse)*t
  }
}

/** Sample additive joint offsets after locomotion/secondary motion and before world-space limb IK.
 * Source transforms are captured once on a transition, including an interrupted transition. */
export class ProceduralAnimator {
  readonly events: ActionEvent[] = []
  readonly eventActions: (CombatActionId|LocomotionId)[] = []
  actionId: CombatActionId|null = null
  sequence = 0
  private readonly gait = new PoseSample()
  private readonly gaitSource = new PoseSample()
  private readonly gaitOutput = new PoseSample()
  private gaitAge = 0
  private transitionIncludesLegs = false
  private readonly action = new PoseSample()
  private readonly source = new PoseSample()
  private readonly output = new PoseSample()
  private readonly joints: (Object3D|undefined)[]
  private readonly axis = new Vector3()
  private readonly twist = new Quaternion()
  private readonly angles = { a:0, elevation:0, roll:0 }
  rootMotionDelta = 0
  readonly current: {
    clip: ActionClipSpec | null; windows: ActionClipSpec['windows'] | null
    action: CombatActionId | LocomotionId | null; phase: number; sequence: number
  } = { clip:null,windows:null,action:null,phase:0,sequence:0 }
  private ready = false
  private locomotion: LocomotionId|null = null
  private previousPhase = -1
  private previousGaitPhase = -1
  private fadeAge = 0
  private fadeDuration = .1
  get twoHandGripWeight() { return this.output.weight }
  get reverseGripWeight() { return this.output.reverse }
  get weaponHandMode() { return this.output.mode }
  get hilt() { return this.output.hilt }
  get aim() { return this.output.aim }
  get roll() { return this.output.roll }
  constructor(readonly module: WeaponModuleSpec, nodes: Record<string,Object3D>) {
    this.joints=humanoidTracks.map(name=>nodes[name])
    // Compile artistic keys on equip; simulation steps only touch existing numeric buffers.
    for (const clip of [...Object.values(module.locomotionSet),...Object.values(module.combatActions)]) frames(clip)
  }
  reset() {
    this.current.clip=null; this.current.windows=null; this.current.action=null; this.current.phase=0; this.current.sequence=0
    this.rootMotionDelta=0
    this.ready=false; this.actionId=null; this.sequence=0; this.locomotion=null; this.previousPhase=-1; this.events.length=0
    this.previousGaitPhase=-1; this.eventActions.length=0
  }

  private sample(clip:ActionClipSpec, phase:number, out:PoseSample, wrist:number, compression:number) {
    const keys=frames(clip), t=clamp01(phase)
    let i=1
    while (i<keys.length-1 && keys[i].phase<t) i++
    const a=keys[i-1], b=keys[i]
    const f=ease(clamp01((t-a.phase)/(b.phase-a.phase)),b.easing)
    for (let j=0;j<out.rotations.length;j++) out.rotations[j].slerpQuaternions(a.rotations[j],b.rotations[j],f)
    out.mode=t>=b.phase ? b.mode : a.mode
    const initial=Number(a.mode==='reverse_grip'), final=Number(b.mode==='reverse_grip')
    out.reverse=clamp01(initial+(final-initial)*f)
    out.weight=clamp01(a.weight+(b.weight-a.weight)*f)
    out.offset.lerpVectors(a.offset,b.offset,f)
    const sweep=clip.sweep
    if (sweep) {
      const u=sampleCurve(sweep.line,t-sweep.delay/clip.duration)
      const angles=sweepAnglesAtTravel(sweep,u,this.angles)
      const yaw=angles.a+wrist
      const elevation=angles.elevation+.29*wrist
      out.roll=angles.roll
      writeAim(yaw,elevation,out.roll,out.aim,this.axis,this.twist)
      const ext=sweep.hand*Math.sin(Math.PI*clamp01(t/.83))
      const bind=sweep.hiltOrigin, radius=sweep.hiltRadius
      out.hilt.set(bind[0]+radius[0]*Math.sin(yaw),bind[1]+radius[1]*Math.sin(elevation)-.07*compression+
        (sweep.hiltLift ?? 0)*Math.cos(Math.PI*t), bind[2]+radius[2]*Math.cos(yaw)+ext)
    } else {
      out.hilt.lerpVectors(a.hilt,b.hilt,f)
      out.aim.slerpQuaternions(a.aim,b.aim,f)
      out.roll=a.roll+(b.roll-a.roll)*f
    }
  }

  private crossed(clip:ActionClipSpec, track:CombatActionId|LocomotionId, after:number, until:number) {
    for (const event of clip.events) if (!event.on && event.t>after && event.t<=until) {
      this.events.push(event)
      this.eventActions.push(track)
    }
  }

  apply(dt:number, locomotion:LocomotionId, gaitPhase:number, actionId:CombatActionId|null,
    actionPhase:number, wristKick=0, compression=0, sequence=0) {
    const gait=this.module.locomotionSet[locomotion], clip=actionId ? this.module.combatActions[actionId] : null
    const restart=actionId!==this.actionId || sequence!==this.sequence ||
      (clip!==null && actionPhase<this.previousPhase-1e-6)
    if (this.locomotion!==locomotion) {
      this.gaitSource.copy(this.gaitOutput)
      this.gaitAge=0
    }
    if (restart) {
      const previous=this.actionId ? this.module.combatActions[this.actionId] : null
      this.transitionIncludesLegs=clip?.layer==='full' || previous?.layer==='full'
      this.source.copy(this.output)
      this.fadeDuration=Math.max(.060,Math.min(.140,(clip??gait).crossFade))
      this.fadeAge=0
    }
    this.events.length=0
    this.eventActions.length=0
    const stridePhase=clamp01(gaitPhase)
    if (!clip || clip.layer==='upper') {
      // Gaits share a foot-cycle clock. Entering a new gait mid-cycle must not
      // replay a footfall from before the transition.
      const after=this.locomotion===locomotion ? this.previousGaitPhase : stridePhase===0 ? -1 : stridePhase
      if (after>stridePhase) {
        this.crossed(gait,locomotion,after,1)
        this.crossed(gait,locomotion,-1,stridePhase)
      } else this.crossed(gait,locomotion,after,stridePhase)
    }
    this.previousGaitPhase=stridePhase
    if (clip && actionId) this.crossed(clip,actionId,restart ? -1 : this.previousPhase,actionPhase)
    const selected=clip ?? gait, currentPhase=clamp01(clip ? actionPhase : gaitPhase)
    const entered=restart || this.current.clip!==selected
    this.rootMotionDelta=!this.ready ? 0 : rootDistanceAt(selected,currentPhase)-
      rootDistanceAt(selected,entered?0:this.current.phase)
    if (!clip && !entered && currentPhase<this.current.phase)
      this.rootMotionDelta+=rootDistanceAt(selected,1)-rootDistanceAt(selected,0)
    this.current.clip=selected
    this.current.windows=selected.windows
    this.current.action=actionId ?? locomotion
    this.current.phase=currentPhase
    this.current.sequence=sequence
    this.actionId=actionId
    this.sequence=sequence
    this.previousPhase=actionPhase
    this.locomotion=locomotion
    this.sample(gait,gaitPhase,this.gait,0,0)
    this.gaitAge+=Math.max(0,dt)
    const gaitFade=Math.max(.060,Math.min(.140,gait.crossFade))
    if (!this.ready || this.gaitAge>=gaitFade) this.gaitOutput.copy(this.gait)
    else this.gaitOutput.blend(this.gaitSource,this.gait,ease(this.gaitAge/gaitFade))
    this.gait.copy(this.gaitOutput)
    if (clip) {
      this.sample(clip,actionPhase,this.action,wristKick,compression)
      for (let i=0;i<upper.length;i++) if (clip.layer==='full' || upper[i])
        this.gait.rotations[i].copy(this.action.rotations[i])
      if (clip.layer==='full') this.gait.offset.copy(this.action.offset)
      this.gait.setHand(this.action)
    }
    if (!this.ready) { this.fadeAge=this.fadeDuration; this.gaitAge=gaitFade }
    this.fadeAge+=Math.max(0,dt)
    if (!this.ready || this.fadeAge>=this.fadeDuration) this.output.copy(this.gait)
    else {
      this.output.blend(this.source,this.gait,ease(this.fadeAge/this.fadeDuration))
      if (!this.transitionIncludesLegs) {
        for (let i=0;i<upper.length;i++) if (!upper[i]) this.output.rotations[i].copy(this.gait.rotations[i])
        this.output.offset.copy(this.gait.offset)
      }
    }
    for (let i=0;i<this.joints.length;i++) this.joints[i]?.quaternion.multiply(this.output.rotations[i])
    this.joints[0]?.position.add(this.output.offset)
    this.ready=true
  }
}
