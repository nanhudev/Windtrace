import { Object3D, Quaternion, Vector3 } from 'three'

class Transform {
  readonly position = new Vector3()
  readonly rotation = new Quaternion()
  parent: Object3D | null = null

  read(node: Object3D) {
    this.position.copy(node.position)
    this.rotation.copy(node.quaternion)
    this.parent = node.parent
  }

  copy(other: Transform) {
    this.position.copy(other.position)
    this.rotation.copy(other.rotation)
    this.parent = other.parent
  }
}

// Transform interpolation is presentation-only. Fixed-step contact geometry
// always sees the latest sampled pose, including exact sword socket transforms.
export class PoseHistory {
  private samples: { node: Object3D; previous: Transform; current: Transform }[]
  private ready = false
  private displayed = false

  constructor(nodes: Object3D[]) {
    this.samples = nodes.map(node => ({ node, previous: new Transform(), current: new Transform() }))
  }

  reset() {
    this.restore()
    this.ready = false
  }

  capture(advance = true) {
    for (const { node, previous, current } of this.samples) {
      if (advance) previous.copy(current)
      current.read(node)
      // Parenting the blade to the hand or saya changes its local frame of reference.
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
    this.displayed = true
  }

  restore() {
    if (!this.displayed) return
    for (const { node, current } of this.samples) {
      node.position.copy(current.position)
      node.quaternion.copy(current.rotation)
    }
    this.displayed = false
  }
}
