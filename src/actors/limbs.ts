import { Object3D, Quaternion, Vector3 } from 'three'
import { clamp } from '../core/config'
const bindAxis=new Vector3(), a=new Vector3(), b=new Vector3(), d=new Vector3(), radial=new Vector3()
const elbow=new Vector3(), ray=new Vector3(), parentRotation=new Quaternion()
const upperBefore = new Quaternion(), lowerBefore = new Quaternion()

function aimJoint(joint: Object3D, link: Object3D, from: Vector3, to: Vector3) {
  joint.parent!.getWorldQuaternion(parentRotation).invert()
  ray.subVectors(to, from).normalize().applyQuaternion(parentRotation)
  joint.quaternion.setFromUnitVectors(bindAxis.copy(link.position).normalize(), ray)
  joint.updateWorldMatrix(false, false)
}

// The pole is a world-space point on the outside of the arm or in front of a knee.
export function solveLimb(upper:Object3D,lower:Object3D,end:Object3D,target:Vector3,pole:Vector3,weight:number,scale:number){
  if(weight<.0001)return
  const blend = clamp(weight, 0, 1)
  upper.getWorldPosition(a)
  b.copy(target)
  d.subVectors(b,a)
  const wanted=d.length()
  if(wanted<.00001)return
  d.divideScalar(wanted)
  const l1=lower.position.length()*scale,l2=end.position.length()*scale
  const len=clamp(wanted,Math.abs(l1-l2)+.0001,l1+l2-.0001)
  b.copy(a).addScaledVector(d,len)
  radial.subVectors(pole,a)
  radial.addScaledVector(d,-radial.dot(d))
  if(radial.lengthSq()<1e-8) {
    if (Math.abs(d.y) < .8) radial.set(0, 1, 0).addScaledVector(d, -d.y)
    else radial.set(1, 0, 0).addScaledVector(d, -d.x)
  }
  radial.normalize()
  const along=(l1*l1-l2*l2+len*len)/(2*len)
  elbow.copy(a).addScaledVector(d,along).addScaledVector(radial,Math.sqrt(Math.max(0,l1*l1-along*along)))
  if (blend < 1) {
    upperBefore.copy(upper.quaternion)
    lowerBefore.copy(lower.quaternion)
  }
  aimJoint(upper, lower, a, elbow)
  aimJoint(lower, end, elbow, b)
  if (blend < 1) {
    upper.quaternion.slerp(upperBefore, 1 - blend)
    lower.quaternion.slerp(lowerBefore, 1 - blend)
  }
}
export function worldRotation(joint:Object3D,rotation:Quaternion,weight=1){
  joint.parent!.getWorldQuaternion(parentRotation).invert().multiply(rotation)
  joint.quaternion.slerp(parentRotation,clamp(weight,0,1))
  joint.updateWorldMatrix(false,false)
}
