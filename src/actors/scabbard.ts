import { Matrix4, Object3D, Quaternion, Vector3 } from 'three'
import { clamp } from '../core/config'
import { Carry } from './carry'
import type { ActionEvent } from '../weapons/module'
import { solveLimb } from './limbs'
import { height } from '../world/terrain'

const v = () => new Vector3(),
  q = () => new Quaternion()
const axisY = v().set(0, 1, 0)
const bladeBasis = q().setFromAxisAngle(v().set(1, 0, 0), Math.PI / 2)
const R = v(),
  W = v(),
  E = v(),
  P = v(),
  D = v(),
  N = v()
const forward = v().set(0, 0, 1)
const rotation = q(),
  inverse = q()
const ease = (n: number) => {
  const t = clamp(n, 0, 1)
  return t * t * (3 - 2 * t)
}
const settle = (n: number) => {
  const t = clamp(n, 0, 1)
  return t * t * t * (10 + t * (-15 + 6 * t))
}
export const sheathPhases = { flick: .14, align: .48, slide: .52, slow: .67, pause: .80, latch: .83, seat: .86 } as const

// Fraction of travel left on the saya axis. Leave the last ~19 mm for the latch.
export function sheathExtension(phase: number) {
  const { slide, pause, latch, seat } = sheathPhases
  if (phase < pause) {
    const travel = clamp((phase - slide) / (pause - slide), 0, 1)
    return 1 - .988 * settle(travel + .33 * travel * (1 - travel))
  }
  return .012 * (1 - settle((phase - latch) / (seat - latch)))
}

export function sheathFocus(carry: Carry) {
  if (carry.state !== 'sheathing') return 0
  const { slide, slow, seat } = sheathPhases
  return ease((carry.phase - slide) / (slow - slide)) *
    (1 - ease((carry.phase - seat) / (1 - seat)))
}
const groundProbeFractions = [.58, .81, 1] as const
const tilted = 26 * Math.PI / 180
export type MetalBeat = 'draw' | 'flick' | 'slide' | 'seat'
export type CarryBeatTracks = { draw: readonly ActionEvent[]; sheath: readonly ActionEvent[] }

const defaultBeats = { draw: 0, flick: sheathPhases.flick, slide: sheathPhases.slide, seat: sheathPhases.seat }
const cueKinds = { draw: 'draw', flick: 'flick', slide: 'scrape', seat: 'seat' } as const
function carryTiming(tracks?: CarryBeatTracks) {
  const times: Record<MetalBeat, number> = { ...defaultBeats }
  const sounds: Record<MetalBeat, boolean> = { draw:true, flick:true, slide:true, seat:true }
  if (tracks) {
    for (const cue of Object.keys(cueKinds) as MetalBeat[]) {
      const event = (cue === 'draw' ? tracks.draw : tracks.sheath).find(e => e.kind === cueKinds[cue] && !e.on)
      sounds[cue] = !!event
      if (event) times[cue] = event.t
    }
  }
  return { times, sounds }
}

// Warp the authored cue time to the physical slide so sound always follows the
// same crossing as the blade, even when a module retimes a flourish.
function segment(t:number, from:number, to:number, a:number, b:number) {
  return a + (b-a)*clamp((t-from)/Math.max(.000001,to-from),0,1)
}
function carryPhase(time: number, cues: Record<MetalBeat,number>) {
  if (time < cues.flick) return segment(time,0,cues.flick,0,sheathPhases.flick)
  if (time < cues.slide) return segment(time,cues.flick,cues.slide,sheathPhases.flick,sheathPhases.slide)
  if (time < cues.seat) return segment(time,cues.slide,cues.seat,sheathPhases.slide,sheathPhases.seat)
  return segment(time,cues.seat,1,sheathPhases.seat,1)
}

// Analytic two-link IK, with a side-specific elbow pole. Rotations are applied over the sampled locomotion pose.
function reachHand(
  nodes: Record<string, Object3D>,
  side: 'L' | 'R',
  target: Vector3,
  weight: number,
  root: Object3D,
) {
  if (weight < 0.001) return
  const left = side === 'L'
  P.set(left ? .77 : -.78, left ? .82 : 1.05, left ? -.24 : -.09)
  root.localToWorld(P)
  solveLimb(left ? nodes.ArmL : nodes.ArmR, left ? nodes.ForeL : nodes.ForeR,
    left ? nodes.HandL : nodes.HandR, target, P, weight, root.scale.x)
}
export class Scabbard {
  mouth = v()
  readonly sayaGrip = v()
  sliding = 0
  onBeat = (_event: MetalBeat) => {}
  private previous = -1
  private fromPos = v()
  private fromRot = q()
  private heldPos = v()
  private heldRot = q()
  private alignedPos = v()
  private alignedRot = q()
  private outPos = v()
  private outRot = q()
  private fromSlide = 0
  private fromPull = 0
  private fromReach = 0
  private pull = 0
  private axial = false
  private lastPhase = 0
  private latestPos=v()
  private latestRot=q()
  private sampled=false
  capture(){
    this.localPose(this.n.Weapon,this.latestPos,this.latestRot)
    this.sampled=true
  }
  private chestSpace=new Matrix4()
  private chestRotation=q()
  private torsoRay=v()
  private armOrigin=v()
  private constrainedGrip = v()
  private rightShoulder = v()
  private leftShoulder = v()
  private extendedPosition = v()
  private extendedAxis = v()
  private seatedRotation = q().setFromUnitVectors(axisY, v().set(
    -.14 * Math.cos(tilted), Math.sin(tilted), Math.sqrt(1 - .14 ** 2) * Math.cos(tilted)))
  private extendedRotation = q()
  private get clearance() { return this.n.TsukaRear ? .023 : .065 }
  private limitGrip(p:Vector3) {
    if(!this.n.TsukaRear)return
    this.n.ArmR.getWorldPosition(this.armOrigin)
    this.root.worldToLocal(this.armOrigin)
    const max=(this.n.ForeR.position.length()+this.n.HandR.position.length())*.984
    this.torsoRay.subVectors(p,this.armOrigin).clampLength(0,max)
    p.copy(this.armOrigin).add(this.torsoRay)
  }
  private keepOutside(p:Vector3,o:Quaternion) {
    if(!this.n.TsukaRear) return
    const chest=this.n.Chest
    chest.updateWorldMatrix(true,false)
    this.chestSpace.copy(chest.matrixWorld).invert().multiply(this.root.matrixWorld)
    const origin=E.copy(p).applyMatrix4(this.chestSpace)
    const dir=this.torsoRay.copy(forward).applyQuaternion(o).transformDirection(this.chestSpace)
    let shift=0
    for(let k=0;k<=30;k++) {
      const t=this.guardZ+(this.length-this.guardZ)*k/30
      const x=origin.x+t*dir.x,y=origin.y+t*dir.y,z=origin.z+t*dir.z
      if(y<-.14 || y>.33 || Math.abs(x)>=.195)continue
      const edge=.153*Math.sqrt(Math.max(0,1-(x/.195)**2))
      if(z>=-edge-.015 && z<edge) shift=Math.max(shift,edge-z+.008)
    }
    if(shift>0) {
      this.root.getWorldQuaternion(inverse).invert()
      chest.getWorldQuaternion(this.chestRotation).premultiply(inverse)
      p.addScaledVector(N.copy(forward).applyQuaternion(this.chestRotation),shift)
    }
  }
  private bladeTurn(from:Quaternion,to:Quaternion,u:number) {
    D.copy(forward).applyQuaternion(from);N.copy(forward).applyQuaternion(to)
    const a=Math.atan2(D.x,D.z), b=Math.atan2(N.x,N.z)
    const yaw=a+(b-a)*u
    const pitch=Math.asin(clamp(D.y,-1,1))*(1-u)+Math.asin(clamp(N.y,-1,1))*u
    P.set(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch))
    D.copy(forward).applyQuaternion(this.outRot)
    this.outRot.premultiply(rotation.setFromUnitVectors(D,P))
  }
  private reachWeight = 0
  private timing: ReturnType<typeof carryTiming>
  private mouthLocal: Vector3
  private guardZ: number
  constructor(
    private root: Object3D,
    private n: Record<string, Object3D>,
    private length: number,
    beats?: CarryBeatTracks,
  ) {
    this.timing = carryTiming(beats)
    this.mouthLocal = n.Mouth.position
    this.guardZ = n.HabakiSeat?.position.z ?? .129
  }
  get handAtMouth() { return this.reachWeight }
  get presented() { return this.pull }
  steadySheath(weight: number) {
    reachHand(this.n, 'L', this.sayaGrip, weight, this.root)
  }
  private localPose(
    object: Object3D,
    position: Vector3,
    orientation: Quaternion,
  ) {
    object.getWorldPosition(position)
    this.root.worldToLocal(position)
    this.root.getWorldQuaternion(inverse).invert()
    object.getWorldQuaternion(orientation).premultiply(inverse)
  }
  private ground: (at: Vector3) => number = at => height(at.x,at.z)
  private sayaWorld = q()
  private sayaParent = q()
  private mountTilt = q()
  private sayaAxis = v()
  private desiredAxis = v()
  private pivot = v()
  private trail = v()

  setGround(sample: (at:Vector3)=>number) { this.ground=sample }

  private clearTerrain(sheath: Object3D) {
    const mount=sheath.parent!
    const scale=this.root.scale.x * sheath.scale.y
    const length=(this.length-this.guardZ+.026)*scale
    const pivot=sheath.localToWorld(this.pivot.copy(this.mouthLocal))
    const rotation=sheath.getWorldQuaternion(this.sayaWorld)
    const axis=this.sayaAxis.copy(axisY).applyQuaternion(rotation)
    const heading=this.trail.set(axis.x,0,axis.z).normalize()
    let pitch=axis.y
    for(let i=0;i<2;i++) {
      const previousPitch=pitch
      const horizontal=Math.sqrt(1-pitch*pitch)
      for (let probe=0; probe<groundProbeFractions.length; probe++) {
        const distance=length*groundProbeFractions[probe]
        const sample=this.desiredAxis.copy(pivot).addScaledVector(heading,-distance*horizontal)
        const ground=this.ground(sample)
        pitch=Math.min(pitch,clamp((pivot.y-ground-.222)/distance,-.32,.92))
      }
      // Unchanged pitch would cast all three rays at exactly the same points.
      if (pitch === previousPitch) break
    }
    if (pitch < axis.y - 1e-5) {
      const desired=this.desiredAxis.copy(heading).multiplyScalar(Math.sqrt(1-pitch*pitch))
      desired.y=pitch
      rotation.premultiply(this.mountTilt.setFromUnitVectors(axis,desired))
      sheath.quaternion.copy(mount.getWorldQuaternion(this.sayaParent).invert().multiply(rotation))
      sheath.position.copy(mount.worldToLocal(pivot).sub(this.trail.copy(this.mouthLocal).multiply(sheath.scale).applyQuaternion(sheath.quaternion)))
    }
    // The curved metal end is offset from the axial probe. On steep edges
    // leave a radius of allowance at its actual world position.
    if (this.n.SayaEnd) {
      const heel = this.n.SayaEnd.getWorldPosition(this.desiredAxis)
      const lift = this.ground(heel) + .207 - heel.y
      if (lift > 0) {
        const socket = sheath.getWorldPosition(this.pivot)
        socket.y += lift
        sheath.position.copy(mount.worldToLocal(socket))
      }
    }
  }

  private setPull(value: number) {
    this.pull = value
    const sheath = this.n.Sheath
    const hipMounted = sheath.parent === this.n.LeftHipScabbardSocket && !!sheath.parent
    if (hipMounted) sheath.position.set(0, 0, 0)
    else sheath.position.set(this.n.TsukaRear ? .266 : .246, .082, .012)
    sheath.quaternion.copy(this.seatedRotation)
    if (value > 0 && this.n.TsukaRear) {
      // Use the current shoulder span to draw the long blade across the front of the body.
      // The left hand presents the saya outboard and the right hand pulls on its bore axis.
      this.n.ArmL.getWorldPosition(this.leftShoulder)
      this.n.ArmR.getWorldPosition(this.rightShoulder)
      this.root.worldToLocal(this.leftShoulder)
      this.root.worldToLocal(this.rightShoulder)
      this.extendedAxis.subVectors(this.rightShoulder, this.leftShoulder).normalize()
      this.extendedAxis.z += .055
      this.extendedAxis.y += .022
      this.extendedAxis.normalize()
      const leftReach = this.n.ForeL.position.length() + this.n.HandL.position.length()
      const rightReach = this.n.ForeR.position.length() + this.n.HandR.position.length()
      const span = N.subVectors(this.rightShoulder, this.leftShoulder).dot(this.extendedAxis)
      const handSpace = (this.length + this.clearance) * sheath.scale.y - span
      const spread = handSpace * leftReach / (leftReach + rightReach) + .025
      this.extendedPosition.copy(this.leftShoulder)
        .addScaledVector(this.extendedAxis, -spread - this.mouthLocal.y * sheath.scale.y)
      this.extendedPosition.y -= .080
      // Present in front of the shoulder line, including a twisted iai windup.
      // A fixed actor-forward offset loses its clearance when the hips turn.
      this.extendedPosition.x += .258 * this.extendedAxis.z
      this.extendedPosition.z -= .258 * this.extendedAxis.x
      this.root.localToWorld(this.extendedPosition)
      sheath.parent!.worldToLocal(this.extendedPosition)
      this.root.getWorldQuaternion(rotation)
      sheath.parent!.getWorldQuaternion(inverse).invert()
      this.extendedAxis.applyQuaternion(rotation).applyQuaternion(inverse)
      this.extendedRotation.setFromUnitVectors(axisY, this.extendedAxis)
      sheath.position.lerp(this.extendedPosition, value)
      sheath.quaternion.slerp(this.extendedRotation, value)
    } else if (value > 0) {
      sheath.position.add(R.set(.339, .172, -.457).multiplyScalar(value))
      R.set(-.13-.645*value, .48-.34*value, .87-.255*value).normalize()
      sheath.quaternion.setFromUnitVectors(axisY, R)
    }
    if(this.n.TsukaRear) this.clearTerrain(sheath)
    sheath.updateWorldMatrix(true, false)
    this.mouth.copy(this.mouthLocal)
    sheath.localToWorld(this.mouth)
    // Support the outside of the saya behind its throat. The inside edge of the
    // palm can touch the lacquer while the wrist and sleeve stay below the steel.
    this.sayaGrip.copy(this.mouthLocal).y -= .059
    sheath.localToWorld(this.sayaGrip)
    this.root.getWorldQuaternion(rotation)
    this.sayaGrip.add(D.set(0, -.068, -.060).applyQuaternion(rotation).multiplyScalar(this.root.scale.x))
  }
  private dock(slide: number) {
    const { Weapon: w, Sheath: s } = this.n
    if (w.parent !== s) s.add(w)
    w.quaternion.copy(bladeBasis)
    w.position.copy(this.mouthLocal).y += this.guardZ + slide * (this.length - this.guardZ + this.clearance)
    this.sliding = slide
  }
  private alignment() {
    const s = this.n.Sheath
    this.alignedPos.copy(this.mouthLocal).y += this.length + this.clearance
    s.localToWorld(this.alignedPos)
    this.root.worldToLocal(this.alignedPos)
    this.root.getWorldQuaternion(inverse).invert()
    s.getWorldQuaternion(this.alignedRot)
      .premultiply(inverse)
      .multiply(bladeBasis)
  }
  private free(p: Vector3, o: Quaternion, transition: number) {
    const w = this.n.Weapon
    if (w.parent !== this.root) this.root.add(w)
    this.constrainedGrip.copy(p)
    this.limitGrip(this.constrainedGrip)
    this.keepOutside(this.constrainedGrip, o)
    p.lerp(this.constrainedGrip, Math.sin(Math.PI * transition) ** .42)
    w.position.copy(p)
    w.quaternion.copy(o)
  }
  update(carry: Carry, dt: number) {
    const { Weapon: w, HandR: hand, Sheath: s } = this.n
    if (carry.serial !== this.previous) {
      this.previous = carry.serial
      if(this.sampled){
        this.fromPos.copy(this.latestPos);this.fromRot.copy(this.latestRot)
      } else this.localPose(w,this.fromPos,this.fromRot)
      this.fromSlide = this.sliding
      this.fromPull = this.pull
      this.fromReach = this.reachWeight
      this.axial = w.parent === s
      this.lastPhase = -0.001

    }
    const phase = carry.state === 'sheathing' ? carryPhase(carry.phase,this.timing.times) : carry.phase
    if (carry.state === 'drawing' && this.timing.sounds.draw &&
        this.lastPhase < this.timing.times.draw && phase >= this.timing.times.draw) this.onBeat('draw')
    if (carry.state === 'drawn') {
      this.setPull(0)
      const mount = this.n.RightHandSocket ?? hand
      if (w.parent !== mount) mount.add(w)
      w.position.set(0, 0, 0)
      w.quaternion.identity()
      this.sliding = 1
      this.reachWeight = 0
      return
    }
    if (carry.state === 'sheathed') {
      this.setPull(0)
      this.dock(0)
      this.reachWeight = 0
      return
    }
    this.localPose(hand, this.heldPos, this.heldRot)
    let rightWeight = 1
    if (carry.state === 'drawing') {
      const clearAt = carry.immediate ? 0.4 : 0.54
      if (this.axial && phase < clearAt) {
        const u = ease(phase / clearAt)
        if (this.fromSlide < 0.01) rightWeight = ease(phase / 0.22)
        this.setPull(this.fromPull + (1 - this.fromPull) * u)
        this.dock(this.fromSlide + (1 - this.fromSlide) * u)
      } else {
        const freePhase = this.axial ? (phase - clearAt) / (1 - clearAt) : phase
        const u = settle(freePhase)
        this.setPull((this.axial ? 1 : this.fromPull) * (1 - u))
        // The end of the guided slide is a fixed reference in actor space.
        if (this.axial) {
          const current = this.pull
          this.setPull(1)
          this.alignment()
          this.setPull(current)
        }
        this.outPos.lerpVectors(
          this.axial ? this.alignedPos : this.fromPos,
          this.heldPos,
          u,
        )
        this.outPos.z += .23 * Math.sin(Math.PI * u) + .10 * Math.sin(Math.PI * freePhase)
        this.outRot.slerpQuaternions(
          this.axial ? this.alignedRot : this.fromRot,
          this.heldRot,
          u,
        )
        // Separate blade direction from grip roll. A shortest quaternion between
        // two rolled wrists can flip the point over the hood during an iai draw.
        this.bladeTurn(this.axial ? this.alignedRot : this.fromRot,this.heldRot,u)
        this.free(this.outPos, this.outRot, u)
        this.sliding = 1
      }
      const guiding = this.fromReach + (1 - this.fromReach) * ease((phase + .04) / .22)
      this.reachWeight = guiding * (1 - ease((phase - clearAt) / .48))
    } else {
      const { flick, align, slide, seat } = sheathPhases
      const seek = .17
      if(this.axial){
        // Reversing a manual draw before the tip has cleared the mouth stays in its bore.
        const insert=settle(phase/seat)
        this.setPull(this.fromPull*(1-insert))
        this.dock(this.fromSlide*(1-insert))
      } else if (phase < align) {
        const u = settle((phase - seek) / (align - seek))
        this.setPull(this.fromPull + (1 - this.fromPull) * u)
        this.alignment()
        this.outPos.lerpVectors(this.fromPos, this.alignedPos, u)
        this.outPos.x -= 0.34 * Math.sin(Math.PI * u)
        this.outPos.z += 0.31 * Math.sin(Math.PI * u)
        this.outRot.slerpQuaternions(this.fromRot, this.alignedRot, u)
        this.bladeTurn(this.fromRot,this.alignedRot,u)
        if (phase < seek) {
          const snap = Math.sin(Math.PI * ease(phase / seek) ** 1.8) * (carry.flourish ? 1 : .42)
          this.outPos.y -= 0.12 * snap
          rotation.setFromAxisAngle(axisY, -0.36 * snap)
          this.outRot.premultiply(rotation)
        }
        this.free(this.outPos, this.outRot, u)
      } else {
        const extension = sheathExtension(phase)
        this.setPull(extension)
        this.dock(extension)
      }
      if (!this.axial && this.timing.sounds.flick && this.lastPhase < flick && phase >= flick)
        this.onBeat('flick')
      if (this.timing.sounds.slide && this.lastPhase < slide && phase >= slide) this.onBeat('slide')
      if (this.timing.sounds.seat && this.lastPhase < seat && phase >= seat) this.onBeat('seat')
      const release = seat + .030 / carry.duration
      rightWeight = 1 - settle((phase - release) / (1-release))
      this.reachWeight = settle(phase / .26) * rightWeight
    }
    // The weapon has its own parent during the overlay. Both hands follow the currently posed prop.
    w.getWorldPosition(W)
    reachHand(this.n, 'R', W, rightWeight, this.root)
    // Enemy arms are shorter than the player's. During their draw attach
    // the free prop to the solved palm, including the raised entrance pose.
    if(!this.n.TsukaRear && carry.state==='drawing' && rightWeight===1 && w.parent){
      hand.getWorldPosition(W)
      w.position.copy(w.parent.worldToLocal(W))
    }
    w.getWorldQuaternion(rotation)
    hand.parent!.getWorldQuaternion(inverse).invert()
    hand.quaternion.slerp(inverse.multiply(rotation), rightWeight)
    reachHand(this.n, 'L', this.sayaGrip, this.reachWeight, this.root)
    this.lastPhase = phase
  }
}
