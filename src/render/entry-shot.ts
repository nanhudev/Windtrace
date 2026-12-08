import { CubicBezierCurve3, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { chapterVistaDistance } from '../world/chapter'
import { clamp } from '../core/config'
import type { Physics } from '../core/physics'

const duration = 1.1

export class EntryShot {
  readonly camera = new PerspectiveCamera(48, 1, .09, chapterVistaDistance)
  private readonly path = new CubicBezierCurve3()
  private readonly opening = new Quaternion()
  private fov = 48
  private elapsed = duration

  get active() {
    return this.elapsed < duration
  }

  get progress() {
    return this.elapsed / duration
  }

  cancel() {
    this.elapsed = duration
  }

  start(title: PerspectiveCamera, chase: PerspectiveCamera) {
    this.elapsed = 0
    this.opening.copy(title.quaternion)
    this.fov = title.fov
    this.path.v0.copy(title.position)
    this.path.v1.copy(title.position).add(new Vector3(1.65, .17, .09))
    this.path.v2.copy(chase.position).add(new Vector3(1.16, .33, -.69))
    this.path.v3.copy(chase.position)
  }

  move(dt: number, chase: PerspectiveCamera, physics: Physics) {
    this.elapsed = Math.min(duration, this.elapsed + dt)
    const phase = clamp(this.progress, 0, 1)
    const eased = phase * phase * (3 - 2 * phase)
    this.path.v3.copy(chase.position)
    this.path.getPoint(eased, this.camera.position)
    physics.clearCameraAnchor(this.camera.position, .23)
    this.camera.quaternion.copy(this.opening).slerp(chase.quaternion, eased)
    this.camera.fov = this.fov + (chase.fov - this.fov) * eased
    this.camera.aspect = chase.aspect
    this.camera.updateProjectionMatrix()
    return this.camera
  }
}
