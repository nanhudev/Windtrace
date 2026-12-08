import { PerspectiveCamera, Vector3 } from 'three'
import { TUNE, clamp, damp } from '../core/config'
import type { Input } from '../core/input'
import type { Physics } from '../core/physics'
export class ChaseCamera {
  camera = new PerspectiveCamera(75, 1, 0.13, 320)
  distance: number = TUNE.camera.distance
  fov: number = TUNE.camera.fov
  impact = 0
  private actual = this.distance
  private aim = new Vector3()
  private arm = new Vector3()
  private target = new Vector3()
  private ready = false
  reset() {
    this.ready = false
    this.impact = 0
  }
  update(
    dt: number,
    position: Vector3,
    speed: number,
    input: Input,
    physics: Physics,
    cinema: number,
    hitDirection?: Vector3,
  ) {
    this.target.copy(position)
    this.target.y += 1.23
    this.target.x += Math.cos(input.yaw) * (0.79 + cinema * TUNE.combat.cameraShoulder)
    this.target.z -= Math.sin(input.yaw) * (0.79 + cinema * TUNE.combat.cameraShoulder)
    if (!this.ready) {
      this.aim.copy(this.target)
      this.ready = true
    } else {
      this.aim.x = damp(this.aim.x, this.target.x, 38, dt)
      this.aim.z = damp(this.aim.z, this.target.z, 38, dt)
      this.aim.y = damp(this.aim.y, this.target.y, 20, dt)
    }
    this.arm.set(
      Math.sin(input.yaw) * Math.cos(input.pitch),
      Math.sin(input.pitch),
      Math.cos(input.yaw) * Math.cos(input.pitch),
    )
    const wanted = this.distance - TUNE.combat.cameraPush * cinema,
      limit = Math.max(
        0.42,
        Math.min(
          wanted,
          physics.cameraDistance(this.aim, this.arm, wanted + 0.1) - 0.065,
        ),
      )
    this.actual = limit < this.actual ? limit : damp(this.actual, limit, 10, dt)
    this.camera.position.copy(this.aim).addScaledVector(this.arm, this.actual)
    this.impact *= Math.exp(-dt * 26)
    this.camera.position.y += this.impact * 0.044
    if(hitDirection) this.camera.position.addScaledVector(hitDirection,this.impact*.046)
    this.camera.lookAt(this.aim)
    this.camera.rotateX(0.115)
    const targetFov = clamp(this.fov + speed * 0.47 - cinema * TUNE.combat.cameraFovPulse, 72, 90)
    this.camera.fov = damp(this.camera.fov, targetFov, 8, dt)
    this.camera.updateProjectionMatrix()
  }
  resize(w: number, h: number) {
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }
}
