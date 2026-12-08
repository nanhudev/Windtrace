import { sayaMouthRim } from '../actors/weapon-model'
import { BladeTrails } from './blade-trails'
import { CombatSignals } from './combat-signals'
import { groundSun } from './daylight'
import * as T from 'three'
import { clamp } from '../core/config'
const V = () => new T.Vector3(),
  tmp = new T.Object3D(),
  direction = V(),
  lipPoint = V(),
  metalDirection = new T.Vector3(.94, .32, 0),
  tint = new T.Color()
type GroundContact = { id: number; center: T.Vector3; size: number; opacity: number }
const maxContacts = 32
const { x: lipX, rx: lipRadiusX, rz: lipRadiusZ } = sayaMouthRim
const lipFacets = [
  [lipX, lipRadiusZ, 1, 0], [lipX, -lipRadiusZ, 1, 0],
  [lipX + lipRadiusX, 0, 0, 1], [lipX - lipRadiusX, 0, 0, 1],
] as const
export class Effects {
  readonly signals: CombatSignals
  readonly trails = new BladeTrails()
  private readonly shadows: GroundContact[] = Array.from({ length: maxContacts }, () => ({
    id: -1, center: V(), size: 0, opacity: 0,
  }))
  private shadowBatch: T.InstancedMesh
  private shadowOpacity = new T.InstancedBufferAttribute(new Float32Array(maxContacts), 1)
  debug: T.LineSegments
  private debugGeo = new T.BufferGeometry()
  private debugPositions = new T.BufferAttribute(new Float32Array((6 + 26 * maxContacts) * 3), 3).setUsage(T.DynamicDrawUsage)
  private debugCount = 0
  constructor(public scene: T.Object3D, ground?: (x: number, z: number) => number) {
    this.signals = new CombatSignals(scene, ground)
    scene.add(this.trails.mesh)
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
    circles.setAttribute('contactOpacity', this.shadowOpacity)
    this.shadowOpacity.setUsage(T.DynamicDrawUsage)
    this.shadowBatch = new T.InstancedMesh(circles, shadowMat, maxContacts)
    this.shadowBatch.name = 'Actor ground contact'
    this.shadowBatch.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.shadowBatch.frustumCulled = false
    this.shadowBatch.count = 0
    this.shadowBatch.renderOrder = 1
    scene.add(this.shadowBatch)
    this.debugGeo.setAttribute('position', this.debugPositions)
    this.debug = new T.LineSegments(
      this.debugGeo,
      new T.LineBasicMaterial({ color: 0xb9c1c2, depthTest: false }),
    )
    this.debug.frustumCulled = false
    this.debug.renderOrder = 8
    this.debug.visible = false
    scene.add(this.debug)
  }
  private shadowSlot(id: number) {
    for (let i = 0; i < this.shadows.length; i++)
      if (this.shadows[i].id === id) return this.shadows[i]
  }
  shadow(id: number, p: T.Vector3, ground: number, size: number) {
    if (p.y - ground >= 2.4) {
      this.hideShadow(id)
      return
    }
    const spot = this.shadowSlot(id) ?? this.shadowSlot(-1)
    if (!spot) return
    spot.id = id
    spot.center.set(p.x, ground + 0.047, p.z)
    const air = clamp(p.y - ground, 0, 2)
    spot.opacity = (0.17 + 0.35 * groundSun(p.x, p.z)) * Math.exp(-1.1 * air)
    spot.size = size * (1 + 0.18 * air)
  }
  warn(id: number, base: T.Vector3, tip: T.Vector3, secondsToCue: number, white: boolean, red = false, peril = false) {
    this.signals.warn(id, base, tip, secondsToCue, white, red, peril)
  }
  hideShadow(id: number) {
    const spot = this.shadowSlot(id)
    if (spot) spot.opacity = 0
  }
  remove(id: number) {
    this.signals.clearCue(id)
    const spot = this.shadowSlot(id)
    if (spot) { spot.id = -1; spot.opacity = 0 }
  }
  windStep(at: T.Vector3, drift: T.Vector3) {
    this.signals.dust(at, 15, .83, tint.setHex(0x9a958a), drift)
  }
  burst(at: T.Vector3, _n: number, _power: number, gold: boolean) {
    this.signals.weaponImpact(at, metalDirection, gold ? 'guard' : 'light')
  }
  dust(at: T.Vector3, n: number, strength = 1, color = 0x9a8d79) {
    this.signals.dust(at, n, strength, tint.setHex(color))
  }
  shock(at: T.Vector3, radius: number, color: number) {
    this.dust(at, Math.ceil(radius * 5), Math.min(1.65, radius * .55), color)
  }
  arrow() { return this.signals.projectile() }
  bladeTrace(root: T.Vector3, tip: T.Vector3, prevTip: T.Vector3, id: number, stage: number, burn = false) {
    if (this.trails.add(root, tip, id, stage, burn)) this.signals.airCut(tip, direction.subVectors(tip, prevTip))
  }
  glint(at: T.Vector3, seat: boolean) { this.signals.glint(at, metalDirection, seat) }
  sheathGlint(mouth: T.Object3D, seat: boolean) {
    mouth.updateWorldMatrix(true, false)
    for (let i = 0; i < lipFacets.length; i++) {
      const facet = lipFacets[i]
      // The cap sits against the guard. Reflect from the metal immediately below it.
      lipPoint.set(facet[0], -.010, facet[1]).applyMatrix4(mouth.matrixWorld)
      direction.set(facet[2], 0, facet[3]).transformDirection(mouth.matrixWorld)
      const span = i < 2 ? .045 : .021
      this.signals.glint(lipPoint, direction, false, seat ? span : span * .66)
    }
  }
  setReduced(reduced: boolean) {
    this.signals.setReduced(reduced)
    this.trails.setReduced(reduced)
  }
  resetField() {
    this.signals.reset()
    this.trails.clear()
    for (const spot of this.shadows) { spot.id = -1; spot.opacity = 0 }
    this.update(0)
  }
  update(dt: number, visualDt = dt) {
    this.signals.tick(visualDt)
    let contacts = 0
    tmp.quaternion.identity()
    for (let i = 0; i < this.shadows.length; i++) {
      const spot = this.shadows[i]
      if (spot.opacity <= 0 || contacts === maxContacts) continue
      tmp.position.copy(spot.center)
      tmp.scale.set(spot.size, 1, spot.size * 0.82)
      tmp.updateMatrix()
      this.shadowBatch.setMatrixAt(contacts, tmp.matrix)
      this.shadowOpacity.setX(contacts++, spot.opacity)
    }
    this.shadowBatch.count = contacts
    this.shadowBatch.visible = contacts > 0
    this.shadowBatch.instanceMatrix.needsUpdate = true
    this.shadowOpacity.needsUpdate = true
    this.trails.update(dt)
  }
  debugPoint(x: number, y: number, z: number) {
    if (this.debugCount < this.debugPositions.count) this.debugPositions.setXYZ(this.debugCount++, x, y, z)
  }
  debugSegment(a: T.Vector3, b: T.Vector3) {
    this.debugPoint(a.x, a.y, a.z)
    this.debugPoint(b.x, b.y, b.z)
  }
  showHitboxes() {
    this.debug.visible = this.debugCount > 0
    this.debugGeo.setDrawRange(0, this.debugCount)
    this.debugPositions.clearUpdateRanges()
    if (this.debugCount) {
      this.debugPositions.addUpdateRange(0, this.debugCount * 3)
      this.debugPositions.needsUpdate = true
    }
    this.debugCount = 0
  }
}
