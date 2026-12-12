import { Object3D, Quaternion, Vector3 } from 'three'
import { solveLimb, worldRotation } from '../actors/limbs'
import { HumanoidRig } from './humanoid-rig'

/** Targets the modeled palm socket, including a tool-specific position and wrist orientation. */
export class TwoHandGripIK {
  private readonly target = new Vector3()
  private readonly rightShoulder = new Vector3()
  private readonly leftShoulder = new Vector3()
  private readonly anchorOffset = new Vector3()
  private readonly palmOffset = new Vector3()
  private readonly pole = new Vector3()
  private readonly ray = new Vector3()
  private readonly wrist = new Quaternion()
  private readonly gripBasis = new Quaternion()

  constructor(private rig: HumanoidRig, private weapon: Object3D, private offhand: Object3D) {}

  // Intersect the main-hand reach sphere with the secondary sphere translated by the grip spacing.
  // The same mount can be changed in place when switching modules; offsets need not lie on Z.
  fitMainTarget(target: Vector3, orientation: Quaternion, weight: number) {
    const { frame, bones } = this.rig
    const { upperArmR, forearmR, handR, upperArmL, forearmL, handL } = bones
    frame.worldToLocal(upperArmR.getWorldPosition(this.rightShoulder))
    const r = (forearmR.position.length() + handR.position.length()) * .977
    if (weight > .001) {
      this.weapon.worldToLocal(this.offhand.getWorldPosition(this.anchorOffset))
      this.anchorOffset.applyQuaternion(orientation)
      frame.worldToLocal(upperArmL.getWorldPosition(this.leftShoulder)).sub(this.anchorOffset)
      const l = (forearmL.position.length() + handL.position.length()) * .972
      for (let i = 0; i < 4; i++) {
        this.ray.subVectors(target, this.leftShoulder).clampLength(0, l)
        target.lerp(this.ray.add(this.leftShoulder), weight)
        this.ray.subVectors(target, this.rightShoulder).clampLength(0, r)
        target.copy(this.rightShoulder).add(this.ray)
      }
    } else {
      this.ray.subVectors(target, this.rightShoulder).clampLength(0, r)
      target.copy(this.rightShoulder).add(this.ray)
    }
  }

  apply(weight: number) {
    if (weight < .0001) return
    const { bones, sockets } = this.rig
    const palm = sockets.leftHandSocket
    this.offhand.getWorldPosition(this.target)
    this.offhand.getWorldQuaternion(this.wrist)
    this.wrist.multiply(this.gripBasis.copy(palm.quaternion).invert())
    // Account for a glove or inset grip pivot away from the wrist bone.
    const scale = bones.handL.getWorldScale(this.ray).x
    this.target.sub(this.palmOffset.copy(palm.position).multiplyScalar(scale).applyQuaternion(this.wrist))
    // Carry the elbow pole with the upper torso. On the heavy follow-through
    // the chest turns past the actor's lateral axis before the blade does.
    bones.chest.localToWorld(this.pole.set(.65, -.18, .15))
    solveLimb(bones.upperArmL, bones.forearmL, bones.handL, this.target, this.pole, weight, scale)
    worldRotation(bones.handL, this.wrist, weight)
  }
}
