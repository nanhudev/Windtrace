import { Object3D, Quaternion, Vector3 } from 'three'
import { clamp, deltaAngle } from '../core/config'
import type { Carry } from './carry'

const v = () => new Vector3(),
  q = () => new Quaternion()
const down = v().set(0, -1, 0),
  axisY = v().set(0, 1, 0)
const bladeBasis = q().setFromAxisAngle(v().set(1, 0, 0), Math.PI / 2)
const R = v(),
  T = v(),
  W = v(),
  E = v(),
  P = v(),
  D = v(),
  N = v(),
  S = v()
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
export const sheathPhases = {
  align: 0.43,
  slide: 0.5,
  slow: 0.66,
  push: 0.79,
  seat: 0.86,
  release: 0.88,
} as const

export function sheathFocus(carry: Carry) {
  if (carry.state !== 'sheathing') return 0
  const { slide, slow, seat } = sheathPhases
  return ease((carry.phase - slide) / (slow - slide)) *
    (1 - ease((carry.phase - seat) / (1 - seat)))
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
  const upper = nodes['Arm' + side],
    fore = nodes['Fore' + side],
    hand = nodes['Hand' + side]
  upper.getWorldPosition(S)
  hand.getWorldPosition(T).lerp(target, weight)
  D.subVectors(T, S)
  const len = D.length()
  if (len < 0.001) return
  D.divideScalar(len)
  const scale = root.scale.x,
    a = 0.285 * scale,
    b = 0.26 * scale,
    distance = clamp(len, 0.05, (a + b) * 0.999)
  T.copy(S).addScaledVector(D, distance)
  P.set(side === 'L' ? 0.8 : -0.8, 1.01, -0.1)
  root.localToWorld(P)
  P.sub(S).addScaledVector(D, -P.dot(D)).normalize()
  const along = (a * a - b * b + distance * distance) / (2 * distance)
  E.copy(S)
    .addScaledVector(D, along)
    .addScaledVector(P, Math.sqrt(Math.max(0, a * a - along * along)))
  const orient = (joint: Object3D, direction: Vector3) => {
    joint.parent!.getWorldQuaternion(inverse).invert()
    joint.quaternion.setFromUnitVectors(
      down,
      direction.normalize().applyQuaternion(inverse),
    )
    joint.updateWorldMatrix(false, false)
  }
  orient(upper, N.subVectors(E, S))
  orient(fore, N.subVectors(T, E))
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
  private reachWeight = 0
  constructor(
    private root: Object3D,
    private n: Record<string, Object3D>,
    private length: number,
  ) {}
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
      0.246 + 0.339 * value,
      0.082 + 0.172 * value,
      0.012 - 0.457 * value,
    )
    R.set(
      -0.13 - 0.645 * value,
      0.48 - 0.34 * value,
      0.87 - 0.255 * value,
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
    w.position.copy(p)
    w.quaternion.copy(o)
  }
  captureTransition(carry: Carry) {
    if (carry.serial !== this.previous)
      this.localPose(this.n.Weapon, this.fromPos, this.fromRot)
  }
  update(carry: Carry, dt: number) {
    const { Weapon: w, HandR: hand, Sheath: s } = this.n
    if (carry.serial !== this.previous) {
      this.previous = carry.serial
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
        if (this.axial) {
          D.copy(forward).applyQuaternion(this.alignedRot)
          N.copy(forward).applyQuaternion(this.heldRot)
          const start = Math.atan2(D.x, D.z)
          const yaw = start + deltaAngle(start, Math.atan2(N.x, N.z)) * u
          const pitch =
            Math.asin(clamp(D.y, -1, 1)) * (1 - u) +
            Math.asin(clamp(N.y, -1, 1)) * u
          P.set(
            Math.sin(yaw) * Math.cos(pitch),
            Math.sin(pitch),
            Math.cos(yaw) * Math.cos(pitch),
          )
          D.copy(forward).applyQuaternion(this.outRot)
          this.outRot.premultiply(rotation.setFromUnitVectors(D, P))
        }
        this.free(this.outPos, this.outRot)
        this.sliding = 1
      }
      this.reachWeight = Math.sin(Math.PI * phase)
    } else {
      const { align, slide, seat, release } = sheathPhases
      const seek = carry.flourish && !this.axial ? 0.19 : 0
      if (!this.axial && phase < align) {
        const u = settle((phase - seek) / (align - seek))
        this.setPull(this.fromPull + (1 - this.fromPull) * u)
        this.alignment()
        this.outPos.lerpVectors(this.fromPos, this.alignedPos, u)
        this.outPos.x -= 0.18 * Math.sin(Math.PI * u)
        this.outPos.z += 0.4 * Math.sin(Math.PI * u)
        this.outRot.slerpQuaternions(this.fromRot, this.alignedRot, u)
        if (phase < seek) {
          const snap = Math.sin(Math.PI * settle(phase / seek))
          this.outPos.y -= 0.12 * snap
          rotation.setFromAxisAngle(axisY, -0.36 * snap)
          this.outRot.premultiply(rotation)
        }
        this.free(this.outPos, this.outRot)
      } else {
        // One continuous slide follows the alignment beat, with a long deceleration into the latch.
        const t = clamp((phase - slide) / (seat - slide), 0, 1)
        const travel = settle(t + 0.22 * t * (1 - t))
        const remaining = 1 - travel
        this.setPull((this.axial ? this.fromPull : 1) * remaining)
        this.dock((this.axial ? this.fromSlide : 1) * remaining)
      }
      if (seek > 0 && this.lastPhase < 0.14 && phase >= 0.14)
        this.onBeat('flick')
      if (this.lastPhase < slide && phase >= slide) this.onBeat('slide')
      if (this.lastPhase < seat && phase >= seat) this.onBeat('seat')
      rightWeight = 1 - settle((phase - release) / (1 - release))
      this.reachWeight = settle(phase / 0.26) * rightWeight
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
