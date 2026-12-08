import { Object3D, Quaternion, Vector3 } from 'three'

class Transform {
  readonly position = new Vector3()
  readonly rotation = new Quaternion()
  parent: Object3D | null = null

  read(object: Object3D) {
    this.position.copy(object.position)
    this.rotation.copy(object.quaternion)
    this.parent = object.parent
  }

  copy(other: Transform) {
    this.position.copy(other.position)
    this.rotation.copy(other.rotation)
    this.parent = other.parent
  }
}

// Drawing only. The combat sweep reads the restored, fixed-step transforms.
export class PoseHistory {
  private samples: { node: Object3D; previous: Transform; current: Transform }[]
  ready = false

  constructor(nodes: Object3D[]) {
    this.samples = nodes.map((node) => ({ node, previous: new Transform(), current: new Transform() }))
  }

  capture() {
    for (const { node, previous, current } of this.samples) {
      previous.copy(current)
      current.read(node)
      // The blade moves between the hand, sheath and root. Its local space changes.
      if (!this.ready || previous.parent !== current.parent) previous.copy(current)
    }
    this.ready = true
  }

  display(alpha: number) {
    if (!this.ready || alpha >= 1) return
    for (const { node, previous, current } of this.samples) {
      node.position.lerpVectors(previous.position, current.position, alpha)
      node.quaternion.slerpQuaternions(previous.rotation, current.rotation, alpha)
    }
  }

  restore() {
    if (!this.ready) return
    for (const { node, current } of this.samples) {
      node.position.copy(current.position)
      node.quaternion.copy(current.rotation)
    }
  }
}
