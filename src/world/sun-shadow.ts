import { DirectionalLight, Vector3, type Camera } from 'three'
import { landscapeShadowLayer } from './visibility'

// A near-field shadow plate travels with the viewpoint. Its basis is fixed to
// the sun, so a world-space point keeps the same phase on the texel lattice.
export class FollowingSunShadow {
  private readonly right: Vector3
  private readonly up: Vector3
  private readonly focus = new Vector3()
  private readonly forward = new Vector3()
  private readonly previous = new Vector3(Infinity, Infinity, Infinity)
  private quality = -1

  constructor(private readonly sun: DirectionalLight, private readonly direction: Vector3) {
    this.right = new Vector3(direction.z, 0, -direction.x).normalize()
    this.up = new Vector3().crossVectors(direction, this.right)
    const shadow = sun.shadow, camera = shadow.camera
    sun.castShadow = true
    camera.layers.set(landscapeShadowLayer)
    camera.left = camera.bottom = -43
    camera.right = camera.top = 43
    camera.near = 1
    camera.far = 225
    camera.updateProjectionMatrix()
    shadow.bias = -.00010
    shadow.normalBias = .021
    shadow.radius = 2.1
    shadow.autoUpdate = false
    this.setQuality(1)
  }

  setQuality(quality: number) {
    if (quality === this.quality) return
    this.quality = quality
    const shadow = this.sun.shadow, size = [1024, 2048, 3072][quality]
    shadow.map?.dispose()
    shadow.map = null
    shadow.mapSize.set(size, size)
    shadow.needsUpdate = true
    this.previous.set(Infinity, Infinity, Infinity)
  }

  update(subject: Vector3, eye: Camera) {
    eye.getWorldDirection(this.forward)
    // The opening provides the ground beneath the aerial camera as its subject.
    // Keeping some of the field ahead covers the next grass slope and gateway.
    this.focus.set(subject.x + this.forward.x * 13, subject.y + 2.5, subject.z + this.forward.z * 13)
    if (this.focus.distanceToSquared(this.previous) < 2.8 ** 2) return false
    this.previous.copy(this.focus)
    const light = this.sun, shadow = light.shadow, camera = shadow.camera
    const texelX = (camera.right - camera.left) / shadow.mapSize.x
    const texelY = (camera.top - camera.bottom) / shadow.mapSize.y
    const u = this.focus.dot(this.right), v = this.focus.dot(this.up)
    this.focus.addScaledVector(this.right, Math.round(u / texelX) * texelX - u)
    this.focus.addScaledVector(this.up, Math.round(v / texelY) * texelY - v)
    light.target.position.copy(this.focus)
    light.position.copy(this.focus).addScaledVector(this.direction, 112)
    light.target.updateWorldMatrix(true, false)
    light.updateWorldMatrix(true, false)
    shadow.updateMatrices(light)
    shadow.needsUpdate = true
    return true
  }
}
