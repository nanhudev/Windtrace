import * as T from 'three'
import { clamp } from '../core/config'
import { impactProfiles, type ImpactKind } from '../game/impact'

const plane = new T.PlaneGeometry(1, 1)
const steel = new T.Color('#e5e9ef')
const hotSteel = new T.Color('#fff0cf')
const darkRed = new T.Color('#ac493e')
const heated = new T.Color('#c9a17f')
const vapor = new T.Color('#a19f94')
const axis = new T.Vector3()
const cueVertex = `
uniform vec3 direction;
uniform vec2 extent;
varying vec2 point;
void main() {
  point = position.xy * 2.0;
  vec2 tangent = normalize((viewMatrix * vec4(direction, 0.0)).xy + vec2(.0001, 0.0));
  vec2 normal = vec2(-tangent.y, tangent.x);
  vec4 center = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  center.xy += tangent * position.x * extent.x + normal * position.y * extent.y;
  gl_Position = projectionMatrix * center;
}`
const cueFragment = `
uniform vec3 tint;
uniform float opacity, warningEdge;
varying vec2 point;
void main() {
  float tail = max(0.0, 1.0 - abs(point.x));
  float width = mix(.04, .30, tail);
  float core = 1.0 - smoothstep(width, width + max(fwidth(point.y), .08), abs(point.y));
  float hair = 1.0 - smoothstep(.035, .035 + max(fwidth(point.y), .05), abs(point.y));
  float value = (core * .72 + hair * .24) * pow(tail, .82) * opacity;
  // A cool flank below the reflection keeps the blade readable against sunlit limestone.
  float flank = warningEdge * tail * (1.0 - smoothstep(.25, .78, abs(point.y + .27)));
  float edge = flank * opacity * .9 * (1.0 - core);
  gl_FragColor = vec4(mix(tint, vec3(.052, .079, .087), edge / max(.0001, value + edge)), value + edge);
  #include <colorspace_fragment>
}`

type Cue = T.Mesh<T.PlaneGeometry, T.ShaderMaterial>
function bladeGlint(warningEdge = false) {
  const mesh = new T.Mesh(plane, new T.ShaderMaterial({
    uniforms: {
      direction: { value: new T.Vector3(1, .2, 0) },
      extent: { value: new T.Vector2(.42, .08) },
      tint: { value: steel.clone() },
      warningEdge: { value: Number(warningEdge) },
      opacity: { value: 0 },
    },
    vertexShader: cueVertex,
    fragmentShader: cueFragment,
    depthWrite: false,
    transparent: true,
  }))
  mesh.visible = false
  mesh.frustumCulled = false
  mesh.renderOrder = 5
  mesh.name = 'Steel edge reflection'
  return mesh
}
type CueSlot = { id: number; mark: Cue; whiteAt: number; bright: boolean }
type Particle = {
  pos: T.Vector3; vel: T.Vector3; color: T.Color
  remaining: number; life: number; size: number; dust: boolean
}

const count = 384
const particleVertex = `
attribute vec3 center;
attribute vec3 velocity;
attribute vec3 tint;
attribute vec3 state;
varying vec3 color;
varying vec3 form;
varying vec2 point;
void main() {
  point = position.xy * 2.0;
  color = tint;
  form = state;
  vec4 at = viewMatrix * vec4(center, 1.0);
  vec3 speed = (viewMatrix * vec4(velocity, 0.0)).xyz;
  vec2 along = normalize(speed.xy + vec2(.0001, 0.0));
  vec2 side = vec2(-along.y, along.x);
  float span = state.x + min(.32, length(speed) * .025);
  if (state.z > .5) span = state.x * 1.6;
  at.xy += along * position.x * span + side * position.y * state.x;
  gl_Position = projectionMatrix * at;
}`
const particleFragment = `
varying vec3 color;
varying vec3 form;
varying vec2 point;
void main() {
  float along = max(0.0, 1.0 - abs(point.x));
  float line = 1.0 - smoothstep(.11, max(.28, .11 + fwidth(point.y)), abs(point.y));
  float alpha = line * pow(along, .68) * form.y;
  if (form.z > .5) {
    float edge = dot(point, point);
    alpha = .17 * form.y * pow(max(0.0, 1.0 - edge), 2.0);
  }
  gl_FragColor = vec4(color, alpha);
  #include <colorspace_fragment>
}`

export class CombatSignals {
  private readonly slots: CueSlot[]
  private readonly contactFlashes: { mark: Cue; end: number }[]
  private readonly projectiles: T.Group[]
  private readonly particles: Particle[] = Array.from({ length: count }, () => ({
    pos: new T.Vector3(), vel: new T.Vector3(), color: new T.Color(), remaining: 0, life: 0, size: 0, dust: false,
  }))
  private readonly geometry = new T.InstancedBufferGeometry().setIndex(plane.index).setAttribute('position', plane.attributes.position)
  private readonly centers = this.attribute('center')
  private readonly velocities = this.attribute('velocity')
  private readonly colors = this.attribute('tint')
  private readonly states = this.attribute('state')
  private readonly stream: T.Mesh
  private time = 0
  private cursor = 0
  private flashCursor = 0
  private reduced = false

  constructor(scene: T.Object3D, private readonly ground?: (x: number, z: number) => number) {
    this.slots = Array.from({ length: 40 }, () => {
      const mark = bladeGlint(true)
      scene.add(mark)
      return { id: 0, mark, whiteAt: 0, bright: false }
    })
    this.contactFlashes = Array.from({ length: 10 }, () => {
      const mark = bladeGlint()
      scene.add(mark)
      return { mark, end: 0 }
    })
    this.projectiles = Array.from({ length: 12 }, () => {
      const group = new T.Group()
      const wood = new T.MeshBasicMaterial({ color: '#302c24' })
      const iron = new T.MeshBasicMaterial({ color: '#6f797b' })
      const feather = new T.MeshBasicMaterial({ color: '#b2a597' })
      const shaft = new T.Mesh(new T.CylinderGeometry(.019, .019, .85, 5).rotateX(Math.PI / 2), wood)
      shaft.position.z = -.42
      const head = new T.Mesh(new T.ConeGeometry(.051, .21, 4).rotateX(Math.PI / 2), iron)
      head.position.z = .018
      const fletch = new T.Mesh(new T.BoxGeometry(.11, .026, .22), feather)
      fletch.position.z = -.74
      group.add(shaft, head, fletch)
      scene.add(group)
      group.visible = false
      return group
    })
    this.stream = new T.Mesh(this.geometry, new T.ShaderMaterial({
      vertexShader: particleVertex,
      fragmentShader: particleFragment,
      transparent: true,
      depthWrite: false,
    }))
    this.stream.frustumCulled = false
    this.stream.visible = false
    this.stream.renderOrder = 4
    this.stream.name = 'Steel filings and ground dust'
    scene.add(this.stream)
    this.geometry.instanceCount = 0
  }

  private attribute(name: string) {
    const attribute = new T.InstancedBufferAttribute(new Float32Array(count * 3), 3).setUsage(T.DynamicDrawUsage)
    this.geometry.setAttribute(name, attribute)
    return attribute
  }

  private reflection(mark: Cue, at: T.Vector3, direction: T.Vector3, color: T.Color, width: number, opacity: number) {
    mark.position.copy(at)
    mark.material.uniforms.direction.value.copy(direction)
    mark.material.uniforms.tint.value.copy(color)
    mark.material.uniforms.extent.value.set(width, width * .19)
    mark.material.uniforms.opacity.value = opacity
    mark.visible = true
  }

  marker(id: number) {
    return this.slots.find(slot => slot.id === id && slot.mark.visible)?.mark
  }

  clearCue(id: number) {
    const slot = this.slots.find(entry => entry.id === id)
    if (!slot) return
    slot.id = 0
    slot.bright = slot.mark.visible = false
  }

  warn(id: number, base: T.Vector3, tip: T.Vector3, seconds: number, white: boolean, heavy: boolean, peril = false) {
    if (!Number.isFinite(seconds) || seconds > .41) {
      this.clearCue(id)
      return
    }
    const slot = this.slots.find(entry => entry.id === id) ?? this.slots.find(entry => entry.id === 0)
    if (!slot) return
    slot.id = id
    if (white && !slot.bright) slot.whiteAt = this.time
    slot.bright = white
    const peak = white && !peril && this.time - slot.whiteAt < .038
    const approach = 1 - clamp(seconds / .41, 0, 1)
    const width = peril ? .33 + approach * .17 : peak ? .64 : white ? .45 : .35 + approach * .09
    const opacity = peril ? .42 + approach * .48 : peak ? 1 : white ? .82 : .54 + approach * .35
    axis.subVectors(tip, base).normalize()
    this.reflection(slot.mark, tip, axis, peril ? darkRed : white ? steel : heavy ? heated : hotSteel,
      width, opacity * (this.reduced ? .58 : 1))
  }

  glint(at: T.Vector3, direction: T.Vector3, warm: boolean, size = .35) {
    const flash = this.contactFlashes[this.flashCursor]
    this.flashCursor = (this.flashCursor + 1) % this.contactFlashes.length
    this.reflection(flash.mark, at, direction, warm ? hotSteel : steel, size, this.reduced ? .53 : .96)
    flash.end = this.time + .038
  }

  private start(at: T.Vector3, color: T.Color, life: number, size: number, dust: boolean) {
    const particle = this.particles[this.cursor]
    this.cursor = (this.cursor + 1) % this.particles.length
    particle.pos.copy(at)
    particle.color.copy(color)
    particle.remaining = particle.life = life
    particle.size = size
    particle.dust = dust
    return particle
  }

  weaponImpact(at: T.Vector3, direction: T.Vector3, kind: ImpactKind) {
    const profile = impactProfiles[kind]
    const clash = kind === 'parry' || kind === 'guard'
    const warm = kind === 'execute' || kind === 'break'
    const amount = this.reduced ? Math.ceil(profile.sparks * .56) : profile.sparks
    for (let i = 0; i < amount; i++) {
      const random = Math.random()
      const color = warm || clash && i % 3 === 0 ? hotSteel : steel
      const spark = this.start(at, color, .17 + random * .34, .011 + random * .018, false)
      const sign = clash && i % 4 === 0 ? -.82 : 1
      spark.vel.set(direction.x * sign + (Math.random() - .5) * profile.spread,
        direction.y * .40 + .18 + Math.random() * .64,
        direction.z * sign + (Math.random() - .5) * profile.spread)
      spark.vel.setLength(profile.speed * (0.72 + random * .79))
    }
    if (clash || warm) this.glint(at, direction, warm, kind === 'guard' ? .28 : .57)
  }

  impact(at: T.Vector3, direction: T.Vector3, kind: 0 | 1 | 2 | 3 | 4) {
    if (kind === 1) {
      this.dust(at, 6, .48, vapor)
      return
    }
    this.weaponImpact(at, direction, kind === 3 ? 'guard' : kind === 2 ? 'break' : 'light')
  }

  dust(at: T.Vector3, amount: number, strength: number, color: T.Color, drift?: T.Vector3) {
    for (let i = 0; i < amount; i++) {
      const angle = Math.random() * Math.PI * 2, spread = .15 + Math.random() * .38
      const x = Math.cos(angle), z = Math.sin(angle)
      const cloud = this.start(at, color, .28 + Math.random() * .35, (.19 + Math.random() * .32) * strength, true)
      cloud.pos.x += x * spread
      cloud.pos.y += .10 + Math.random() * .12
      cloud.pos.z += z * spread
      cloud.vel.set(x * 1.35 * strength, .15 + Math.random() * .52, z * 1.35 * strength)
      if (drift) cloud.vel.addScaledVector(drift, -.62 - Math.random() * .83)
    }
  }

  airCut(at: T.Vector3, direction: T.Vector3) {
    if (direction.lengthSq() < .001) return
    const cut = this.start(at, vapor, .11, .017, false)
    cut.vel.copy(direction).setLength(7)
    cut.color.multiplyScalar(.73)
  }

  projectile() {
    const arrow = this.projectiles.find(item => !item.visible)
    if (arrow) arrow.visible = true
    return arrow
  }

  releaseProjectile(mesh: T.Group) { mesh.visible = false }

  tick(dt: number) {
    this.time += dt
    for (const flash of this.contactFlashes)
      if (flash.end <= this.time) flash.mark.visible = false

    let live = 0
    for (const particle of this.particles) {
      if (particle.remaining <= 0) continue
      particle.remaining -= dt
      if (particle.remaining <= 0) continue
      if (particle.dust) particle.vel.multiplyScalar(Math.exp(-3.7 * dt))
      else particle.vel.y -= 14 * dt
      particle.pos.addScaledVector(particle.vel, dt)
      if (!particle.dust && particle.vel.y < 0) {
        const floor = this.ground?.(particle.pos.x, particle.pos.z) ?? 0
        if (particle.pos.y < floor + .015) {
          particle.pos.y = floor + .015
          particle.vel.y *= -.38
          particle.vel.x *= .68
          particle.vel.z *= .68
        }
      }
      const life = particle.remaining / particle.life
      const size = particle.size * (particle.dust ? 1.35 - life * .55 : .47 + .53 * life)
      this.centers.setXYZ(live, particle.pos.x, particle.pos.y, particle.pos.z)
      this.velocities.setXYZ(live, particle.vel.x, particle.vel.y, particle.vel.z)
      this.colors.setXYZ(live, particle.color.r, particle.color.g, particle.color.b)
      this.states.setXYZ(live++, size, particle.dust ? Math.sin(Math.PI * life) : life ** .65, Number(particle.dust))
    }
    this.geometry.instanceCount = live
    this.stream.visible = live > 0
    if (live > 0) {
      this.centers.needsUpdate = this.velocities.needsUpdate = this.colors.needsUpdate = this.states.needsUpdate = true
    }
  }

  setReduced(reduced: boolean) { this.reduced = reduced }

  hideTactical() {
    for (const slot of this.slots) {
      slot.id = 0
      slot.bright = slot.mark.visible = false
    }
  }

  reset() {
    this.hideTactical()
    for (const flash of this.contactFlashes) flash.mark.visible = false
    for (const arrow of this.projectiles) arrow.visible = false
    for (const particle of this.particles) particle.remaining = 0
    this.geometry.instanceCount = 0
    this.stream.visible = false
  }
}
