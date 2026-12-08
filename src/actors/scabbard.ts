import { Matrix4, Object3D, Quaternion, Vector3 } from 'three'
import { clamp } from '../core/config'
import { Carry } from './carry'
import { solveLimb } from './limbs'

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
const mouthY = 0.104,
  guardZ = 0.129
export type MetalBeat = 'draw' | 'flick' | 'slide' | 'seat'

// Analytic two-link IK, with a side-specific elbow pole. Rotations are applied over the sampled locomotion pose.
function reachHand(
  nodes: Record<string, Object3D>,
  side: 'L' | 'R',
  target: Vector3,
  weight: number,
  root: Object3D,
) {
  if (weight < 0.001) return
  P.set(side === 'L' ? .78 : -.78,1.05,-.09)
  root.localToWorld(P)
  solveLimb(nodes['Arm'+side],nodes['Fore'+side],nodes['Hand'+side],target,P,weight,root.scale.x)
}
export class Scabbard {
  mouth = v()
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
      const t=.129+(this.length-.129)*k/30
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
  constructor(
    private root: Object3D,
    private n: Record<string, Object3D>,
    private length: number,
  ) {}
  get handAtMouth() { return this.reachWeight }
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
  private setPull(value: number) {
    this.pull = value
    const sheath = this.n.Sheath
    sheath.position.set(
      0.246 + 0.264 * value,
      0.082 + 0.085 * value,
      0.012 - 0.675 * value,
    )
    R.set(
      -0.13 - 0.224 * value,
      0.48 - 0.272 * value,
      0.87 + 0.042 * value,
    ).normalize()
    sheath.quaternion.setFromUnitVectors(axisY, R)
    sheath.updateWorldMatrix(true, false)
    this.mouth.set(0, mouthY, 0)
    sheath.localToWorld(this.mouth)
  }
  private dock(slide: number) {
    const { Weapon: w, Sheath: s } = this.n
    if (w.parent !== s) s.add(w)
    w.quaternion.copy(bladeBasis)
    w.position.set(
      0,
      mouthY + guardZ + slide * (this.length - guardZ + 0.065),
      0,
    )
    this.sliding = slide
  }
  private alignment() {
    const s = this.n.Sheath
    this.alignedPos.set(0, mouthY + this.length + 0.065, 0)
    s.localToWorld(this.alignedPos)
    this.root.worldToLocal(this.alignedPos)
    this.root.getWorldQuaternion(inverse).invert()
    s.getWorldQuaternion(this.alignedRot)
      .premultiply(inverse)
      .multiply(bladeBasis)
  }
  private free(p: Vector3, o: Quaternion) {
    const w = this.n.Weapon
    if (w.parent !== this.root) this.root.add(w)
    this.limitGrip(p)
    this.keepOutside(p,o)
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
      this.axial = w.parent === s
      this.lastPhase = -0.001
      if (carry.state === 'drawing') this.onBeat('draw')
    }
    const phase = carry.phase
    if (carry.state === 'drawn') {
      this.setPull(0)
      if (w.parent !== hand) hand.add(w)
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
        const u = ease(this.axial ? (phase - clearAt) / (1 - clearAt) : phase)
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
        this.outPos.z += 0.26 * Math.sin(Math.PI * u)
        this.outRot.slerpQuaternions(
          this.axial ? this.alignedRot : this.fromRot,
          this.heldRot,
          u,
        )
        // Separate blade direction from grip roll. A shortest quaternion between
        // two rolled wrists can flip the point over the hood during an iai draw.
        this.bladeTurn(this.axial ? this.alignedRot : this.fromRot,this.heldRot,u)
        this.free(this.outPos, this.outRot)
        this.sliding = 1
      }
      this.reachWeight = Math.sin(Math.PI * Math.min(1,phase*1.06))
    } else {
      const seek = carry.flourish ? 0.22 : 0
      if(this.axial){
        // Reversing a manual draw before the tip has cleared the mouth stays in its bore.
        const insert=ease(phase/.86)
        this.setPull(this.fromPull*(1-insert))
        this.dock(this.fromSlide*(1-insert))
      } else if (phase < 0.52) {
        const u = ease((phase - seek) / (0.52 - seek))
        this.setPull(this.fromPull + (1 - this.fromPull) * u)
        this.alignment()
        this.outPos.lerpVectors(this.fromPos, this.alignedPos, u)
        this.outPos.x -= 0.34 * Math.sin(Math.PI * u)
        this.outPos.z += 0.31 * Math.sin(Math.PI * u)
        this.outRot.slerpQuaternions(this.fromRot, this.alignedRot, u)
        this.bladeTurn(this.fromRot,this.alignedRot,u)
        if (phase < seek) {
          const snap = Math.sin(Math.PI * ease(phase / seek))
          this.outPos.y -= 0.12 * snap
          rotation.setFromAxisAngle(axisY, -0.36 * snap)
          this.outRot.premultiply(rotation)
        }
        this.free(this.outPos, this.outRot)
      } else {
        const insert = ease((phase - 0.52) / 0.34)
        this.setPull(1 - insert)
        this.dock(1 - insert)
      }
      if (carry.flourish && this.lastPhase < 0.14 && phase >= 0.14)
        this.onBeat('flick')
      if (this.lastPhase < 0.52 && phase >= 0.52) this.onBeat('slide')
      if (this.lastPhase < 0.86 && phase >= 0.86) this.onBeat('seat')
      const release = .86 + .030 / carry.duration
      rightWeight = 1 - ease((phase - release) / (1-release))
      this.reachWeight = ease(phase / 0.26) * rightWeight
    }
    // The weapon has its own parent during the overlay. Both hands follow the currently posed prop.
    w.getWorldPosition(W)
    reachHand(this.n, 'R', W, rightWeight, this.root)
    w.getWorldQuaternion(rotation)
    hand.parent!.getWorldQuaternion(inverse).invert()
    hand.quaternion.slerp(inverse.multiply(rotation), rightWeight)
    reachHand(this.n, 'L', this.mouth, this.reachWeight, this.root)
    this.lastPhase = phase
  }
}
