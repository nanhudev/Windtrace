import * as T from 'three'
import { clamp } from '../core/config'
import { groundSun } from './daylight'

type GroundContact = { id: number; center: T.Vector3; size: number; opacity: number }

// The staged opening and playable field each keep their own visible cast.
export class GroundContacts {
  private readonly shadows: GroundContact[]
  private readonly mesh: T.InstancedMesh
  private readonly opacity: T.InstancedBufferAttribute
  private readonly pose = new T.Object3D()

  constructor(scene: T.Object3D, capacity: number) {
    this.shadows = Array.from({ length: capacity }, () => ({
      id: -1, center: new T.Vector3(), size: 0, opacity: 0,
    }))
    this.opacity = new T.InstancedBufferAttribute(new Float32Array(capacity), 1)
    const shadowMat = new T.ShaderMaterial({
      uniforms: { ink: { value: new T.Color('#26291f') } },
      vertexShader: `
        attribute float contactOpacity;
        varying float opacity;
        varying vec2 contactUv;
        void main() {
          opacity = contactOpacity;
          contactUv = uv * 2.0 - 1.0;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 ink;
        varying float opacity;
        varying vec2 contactUv;
        void main() {
          float edge = 1.0 - smoothstep(.07, 1.0, dot(contactUv, contactUv));
          gl_FragColor = vec4(ink, edge * edge * opacity);
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
    const circles = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
    circles.setAttribute('contactOpacity', this.opacity)
    this.opacity.setUsage(T.DynamicDrawUsage)
    this.mesh = new T.InstancedMesh(circles, shadowMat, capacity)
    this.mesh.name = 'Actor ground contact'
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.mesh.frustumCulled = false
    this.mesh.count = 0
    this.mesh.renderOrder = 1
    scene.add(this.mesh)
  }
  private slot(id: number) {
    for (let i = 0; i < this.shadows.length; i++) {
      if (this.shadows[i].id === id) return this.shadows[i]
    }
  }
  set(id: number, p: T.Vector3, ground: number, size: number) {
    if (p.y - ground >= 2.4) {
      this.hide(id)
      return
    }
    const spot = this.slot(id) ?? this.slot(-1)
    if (!spot) return
    spot.id = id
    spot.center.set(p.x, ground + 0.047, p.z)
    const air = clamp(p.y - ground, 0, 2)
    spot.opacity = (0.17 + 0.35 * groundSun(p.x, p.z)) * Math.exp(-1.1 * air)
    spot.size = size * (1 + 0.18 * air)
  }
  hide(id: number) {
    const spot = this.slot(id)
    if (spot) { spot.id = -1; spot.opacity = 0 }
  }
  remove(id: number) {
    this.hide(id)
  }
  clear() {
    for (const spot of this.shadows) { spot.id = -1; spot.opacity = 0 }
  }
  update() {
    let contacts = 0
    this.pose.quaternion.identity()
    for (let i = 0; i < this.shadows.length; i++) {
      const spot = this.shadows[i]
      if (spot.opacity <= 0) continue
      this.pose.position.copy(spot.center)
      this.pose.scale.set(spot.size, 1, spot.size * 0.82)
      this.pose.updateMatrix()
      this.mesh.setMatrixAt(contacts, this.pose.matrix)
      this.opacity.setX(contacts++, spot.opacity)
    }
    this.mesh.count = contacts
    this.mesh.visible = contacts > 0
    this.mesh.instanceMatrix.needsUpdate = true
    this.opacity.needsUpdate = true
  }
}
