import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { height } from '../world/terrain'
import { frontCapacity, type WindFront } from '../game/wind-moves'
import { techniqueTune } from '../game/techniques'

const surfaceVertex = /* glsl */ `
varying vec2 uvWind;
varying vec3 viewWind;
void main() {
  uvWind = uv;
  vec4 view = modelViewMatrix * vec4(position, 1.);
  viewWind = view.xyz;
  gl_Position = projectionMatrix * view;
}`
const surfaceFragment = /* glsl */ `
uniform vec3 innerColor, edgeColor;
uniform float age, opacity, mode;
varying vec2 uvWind;
varying vec3 viewWind;
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  vec2 uv = uvWind;
  vec3 normal = normalize(cross(dFdx(viewWind), dFdy(viewWind)) + vec3(1.e-7));
  float fresnel = pow(1. - abs(dot(normal, normalize(-viewWind))), 2.2);
  float vapor = .58 * noise(uv * vec2(24., 5.) - vec2(age * 1.2, -age * 3.)) +
                .42 * noise(uv * vec2(55., 18.) + vec2(age * 6., age * 2.));
  float scroll = sin(uv.y * 35. + uv.x * 18. - age * 27. + vapor * 3.);
  float grain = smoothstep(.08, .55, vapor + opacity * .28);
  float tips = pow(max(0., sin(uv.x * 3.141593)), .5);
  float knife = exp(-abs(uv.y - .085) * 33.);
  float stream = fresnel * .64 + max(0., scroll) * .36;
  float ribbon = tips * (knife * .85 + pow(1. - uv.y, 1.7) * (.2 + .3 * stream));
  float ring = exp(-abs(uv.y - .44) * 8.) * (.46 + .54 * max(0., scroll));
  vec3 color = mix(edgeColor, innerColor, clamp(knife * .86 + fresnel * .2, 0., 1.));
  float coverage = ribbon;
  if (mode > .5) coverage = ring * (.58 + .42 * fresnel);
  if (mode > 1.5) coverage = sin(3.141593 * uv.y) * (.28 + .49 * fresnel + .23 * max(0., scroll));
  if (mode > 2.5) {
    coverage = .31 + fresnel * .54;
    color = mix(edgeColor, innerColor, .08 + fresnel * .86);
  }
  if (mode > 3.5) {
    coverage = (.045 + pow(fresnel, 1.7) * .79) * (.24 + .76 * max(0., scroll));
    color = mix(edgeColor, innerColor, fresnel * .52);
  }
  gl_FragColor = vec4(color * (.72 + .42 * grain), clamp(coverage * grain * opacity, 0., 1.));
}`

const sparkVertex = /* glsl */ `
attribute vec3 seedWind;
uniform float age, extent, mode;
varying vec2 uvWind;
varying float opacityWind, tint;
void main() {
  uvWind = uv;
  tint = seedWind.z;
  float angle = seedWind.x * 6.283185 + age * (1.8 + tint);
  float spread = sqrt(seedWind.y) * extent;
  float ring = (.18 + .82 * clamp(age * 2.15, 0., 1.)) * spread;
  vec3 offset = vec3(cos(angle) * ring, age * (1.2 + 3.2 * tint) - age * age * 3., sin(angle) * ring);
  if (mode > .5) {
    float gather = pow(max(0., 1. - age * 2.85), 1.35);
    offset = vec3(cos(angle) * spread, .24 + tint * 2.8, sin(angle) * spread) * gather;
  }
  if (mode > 1.5) {
    offset = vec3(cos(angle) * spread * .34, age * (1.7 + tint * 2.8) - age * age * 3., spread * (.48 + age * 1.5));
  }
  vec4 view = modelViewMatrix * vec4(offset, 1.);
  float roll = angle * 1.84 + age * 15.;
  vec2 leaf = mat2(cos(roll), -sin(roll), sin(roll), cos(roll)) * position.xy;
  view.xy += leaf * (.35 + tint * 1.12);
  opacityWind = smoothstep(0., .055 + .055 * tint, age);
  gl_Position = projectionMatrix * view;
}`
const sparkFragment = /* glsl */ `
uniform vec3 innerColor, edgeColor;
uniform float opacity;
varying vec2 uvWind;
varying float opacityWind, tint;
void main() {
  vec2 p = abs(uvWind - vec2(.5)) * 2.;
  float leaf = max(0., 1. - p.y - p.x * p.x);
  gl_FragColor = vec4(mix(edgeColor, innerColor, tint), smoothstep(0., .38, leaf) * opacityWind * opacity);
}`

const jade = new T.Color(.13, 2.25, 1.68), frost = new T.Color(1.9, 3.75, 4.5),
  gold = new T.Color(4.6, 2.4, .54), ivory = new T.Color(5.1, 4.35, 2.65),
  ink = new T.Color(.016, .13, .105), echo = new T.Color(.09, 1.36, 1.02), leaf = new T.Color(.37, .98, .27)
const releaseTilts = [1.65, -1.45, .35] as const

function material(mode: number, particles = false, ghost = false) {
  return new T.ShaderMaterial({
    uniforms: {
      innerColor: { value: frost.clone() }, edgeColor: { value: jade.clone() },
      age: { value: 0 }, opacity: { value: 1 }, mode: { value: mode }, extent: { value: 1 },
    },
    vertexShader: particles ? sparkVertex : surfaceVertex,
    fragmentShader: particles ? sparkFragment : surfaceFragment,
    side: T.DoubleSide, transparent: true, depthWrite: false, toneMapped: false,
    blending: ghost ? T.NormalBlending : T.AdditiveBlending, forceSinglePass: true,
  })
}

type WindMesh = T.Mesh<T.BufferGeometry, T.ShaderMaterial>

function mesh(geo: T.BufferGeometry, mat: T.ShaderMaterial, name: string): WindMesh {
  const result = new T.Mesh(geo, mat)
  result.name = name
  result.frustumCulled = false
  result.visible = false
  result.renderOrder = 6
  return result
}

function strip(segments: number, rows: number) {
  const positions = new T.Float32BufferAttribute(new Float32Array((segments + 1) * rows * 3), 3).setUsage(T.DynamicDrawUsage)
  const uv = [], indices = []
  for (let i = 0; i <= segments; i++) {
    for (let j = 0; j < rows; j++) {
      uv.push(i / segments, j / (rows - 1))
      if (i > 0 && j > 0) {
        const b = i * rows + j, a = b - rows
        indices.push(a - 1, b - 1, b, a - 1, b, a)
      }
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', positions)
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geo.setIndex(indices)
  return { geo, positions }
}

class Ribbon {
  private rows = 5
  private strip = strip(techniqueTune.wave.segments, this.rows)
  readonly model = mesh(this.strip.geo, material(0), 'wind-art-ribbon')
  tint(name: string, inner: T.Color, edge: T.Color) {
    this.model.name = name
    this.model.material.uniforms.innerColor.value.copy(inner)
    this.model.material.uniforms.edgeColor.value.copy(edge)
  }
  show(front: WindFront, tail: number, tilt: number, thickness: number) {
    const { arc } = front
    const sin = Math.sin(arc.facing), cos = Math.cos(arc.facing)
    const { positions } = this.strip
    const travel = Math.min(1, .5 + arc.distance / 5)
    for (let i = 0; i < arc.front.length; i++) {
      const edge = arc.front[i], side = i * 2 / (arc.front.length - 1) - 1
      const taper = Math.sqrt(Math.max(0, 1 - side * side))
      for (let j = 0; j < this.rows; j++) {
        const t = j / (this.rows - 1), back = t * tail * (.28 + .72 * taper)
        const x = edge.x - sin * back, z = edge.z - cos * back
        const surface = height(x, z)
        const lift = .95 + side * tilt * travel + t * thickness * taper
        positions.setXYZ(i * this.rows + j, x, surface + Math.max(.065, lift), z)
      }
    }
    positions.needsUpdate = true
    this.model.visible = true
  }
}

const ringTorus = new T.TorusGeometry(1, .025, 5, 56)
class ExpandingRing {
  private readonly surface = strip(56, 3)
  readonly models = [mesh(this.surface.geo, material(1), 'wind-art-ground-ring'),
    mesh(ringTorus, material(1), 'wind-art-shear-ring'), mesh(ringTorus, material(1), 'wind-art-shear-ring')]
  readonly origin = new T.Vector3()
  life = 0
  duration = 0
  reach = 0
  whirl = false
  show() {
    if (this.life <= 0) {
      for (const model of this.models) model.visible = false
      return
    }
    const age = this.duration - this.life, t = age / this.duration
    const radius = this.reach * (this.whirl ? .78 + Math.sin(age * 7) * .1 : .04 + .96 * (1 - (1 - t) ** 3))
    const { positions } = this.surface
    for (let i = 0; i <= 56; i++) {
      const a = i / 56 * Math.PI * 2, sin = Math.sin(a), cos = Math.cos(a)
      for (let j = 0; j < 3; j++) {
        const r = radius + (j - 1) * Math.max(.11, radius * .065), x = this.origin.x + cos * r, z = this.origin.z + sin * r
        positions.setXYZ(i * 3 + j, x, height(x, z) + .064, z)
      }
    }
    positions.needsUpdate = true
    for (let i = 0; i < this.models.length; i++) {
      const model = this.models[i]
      model.visible = true
      model.material.uniforms.age.value = age
      model.material.uniforms.opacity.value = Math.min(1, (1 - t) * 4) * (i === 0 ? 1 : .79)
      if (!i) continue
      model.position.copy(this.origin).y += .32 + .16 * i + .24 * t
      model.rotation.set(Math.PI / 2 + (i === 1 ? -.15 : .31), age * (i === 1 ? 4.8 : -6.2), i * 2)
      model.scale.setScalar(radius * (i === 1 ? .91 : .73))
    }
  }
}

function leaves() {
  const geo = new T.InstancedBufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute([-.063, 0, 0, 0, -.113, 0, .063, 0, 0, 0, .113, 0], 3))
  geo.setAttribute('uv', new T.Float32BufferAttribute([0, .5, .5, 0, 1, .5, .5, 1], 2))
  geo.setIndex([0, 1, 2, 0, 2, 3])
  const seeds = new Float32Array(64 * 3)
  for (let i = 0; i < seeds.length; i++) seeds[i] = (i * .61803398875 + .46) % 1
  geo.setAttribute('seedWind', new T.InstancedBufferAttribute(seeds, 3))
  geo.instanceCount = 56
  return geo
}

function ghostShape() {
  const parts: T.BufferGeometry[] = [
    new T.CylinderGeometry(.28, .52, 1.05, 7, 1, true).scale(1, 1, .68).rotateX(.56).translate(0, .86, .025),
    new T.IcosahedronGeometry(.22, 1).scale(.96, 1.29, 1.14).rotateX(.52).translate(0, 1.57, .38),
    new T.ConeGeometry(.18, .48, 6).scale(1, 1, .64).rotateX(-1.26).translate(0, 1.59, .22),
    new T.CylinderGeometry(.12, .085, .79, 6).rotateX(-.67).rotateZ(-.57).translate(.31, .96, .24),
    new T.CylinderGeometry(.13, .093, .88, 6).rotateX(.58).translate(-.17, .49, -.28),
    new T.CylinderGeometry(.12, .089, .77, 6).rotateX(-.62).translate(.16, .45, .4),
    new T.BoxGeometry(.037, 1.05, .028).rotateX(-.9).rotateZ(-.58).translate(.52, .96, .66),
  ]
  const loose = parts.map(part => part.index ? part.toNonIndexed() : part)
  const joined = mergeGeometries(loose)
  for (const part of loose) if (!parts.includes(part)) part.dispose()
  for (const part of parts) part.dispose()
  if (!joined) throw new Error('Wind ghost geometry could not be joined')
  return joined
}

type Timed = { model: WindMesh; life: number; duration: number }
function show(slot: Timed, origin: T.Vector3, duration: number, inner: T.Color, edge: T.Color) {
  const model = slot.model
  slot.life = slot.duration = duration
  model.position.copy(origin)
  model.material.uniforms.innerColor.value.copy(inner)
  model.material.uniforms.edgeColor.value.copy(edge)
  model.material.uniforms.age.value = 0
  model.material.uniforms.opacity.value = 1
  model.visible = true
}

function oldest<TimedSlot extends { life: number }>(slots: TimedSlot[]) {
  return slots.reduce((a, b) => a.life <= b.life ? a : b)
}

export class WindArtEffects {
  readonly group = new T.Group()
  private ribbons = Array.from({ length: frontCapacity }, () => ({
    core: new Ribbon(), fringe: new Ribbon(), serial: 0, fade: 0, age: 0,
  }))
  private rings = Array.from({ length: 11 }, () => new ExpandingRing())
  private leafGeometry = leaves()
  private sparks = Array.from({ length: 14 }, () => ({
    model: mesh(this.leafGeometry, material(0, true), 'wind-art-leaves'), life: 0, duration: 0,
  }))
  private ghosts: Timed[]
  private cone = mesh(new T.LatheGeometry([
    new T.Vector2(1.06, -.5), new T.Vector2(.94, .42), new T.Vector2(.67, 1.23),
    new T.Vector2(.32, 2.03), new T.Vector2(.03, 2.66),
  ], 32), material(2), 'wind-art-cone')
  private shell = mesh(new T.SphereGeometry(1, 28, 17), material(4), 'wind-art-charge')
  private coneSlot = { model: this.cone, life: 0, duration: 0 }

  constructor(scene: T.Object3D) {
    const shape = ghostShape()
    this.ghosts = Array.from({ length: 9 }, () => ({
      model: mesh(shape, material(3, false, true), 'wind-art-ghost'), life: 0, duration: 0,
    }))
    for (const { core, fringe } of this.ribbons) this.group.add(core.model, fringe.model)
    for (const ring of this.rings) this.group.add(...ring.models)
    for (const slot of [...this.sparks, ...this.ghosts, this.coneSlot]) this.group.add(slot.model)
    this.group.add(this.shell)
    scene.add(this.group)
  }

  front(front: WindFront) {
    const slot = this.ribbons[front.slot]
    const slash = front.kind === 'slash'
    const release = front.kind === 'release'
    if (slot.serial !== front.serial) {
      slot.serial = front.serial
      slot.age = 0
      const name = 'wind-art-' + front.kind
      const hot = slash || front.enhanced || release
      slot.core.tint(name, hot ? ivory : frost, front.enhanced || release && front.layer === 1 ? gold : jade)
      slot.fringe.tint(name, front.enhanced ? ivory : frost, jade)
    }
    slot.fade = release ? .39 : slash ? .29 : .19
    const tilt = slash ? front.enhanced ? 1.85 : 1.25 : release ? releaseTilts[front.layer] : 0
    slot.core.show(front, release ? 2.65 : slash ? 1.65 : .95, tilt, slash || release ? .34 : -.17)
    slot.fringe.show(front, release ? 3.1 : slash ? 2.35 : 1.65, tilt * -.63, slash || release ? .93 : .38)
  }

  ring(origin: T.Vector3, reach: number, warm = false, duration = .57, whirl = false) {
    const slot = oldest(this.rings)
    slot.origin.copy(origin)
    slot.reach = reach
    slot.duration = slot.life = duration
    slot.whirl = whirl
    for (const model of slot.models) {
      model.material.uniforms.innerColor.value.copy(warm ? ivory : frost)
      model.material.uniforms.edgeColor.value.copy(warm ? gold : jade)
    }
    slot.show()
  }

  particles(origin: T.Vector3, facing: number, extent: number, style: 'leaves' | 'slash' | 'gather' | 'gold') {
    const slot = oldest(this.sparks)
    const gathering = style === 'gather', goldColor = gathering || style === 'gold' || style === 'slash'
    show(slot, origin, gathering ? .35 : .62, goldColor ? ivory : frost, goldColor ? gold : leaf)
    slot.model.rotation.y = facing
    slot.model.material.uniforms.mode.value = gathering ? 1 : style === 'slash' ? 2 : 0
    slot.model.material.uniforms.extent.value = extent
  }

  ghost(origin: T.Vector3, facing: number, bright = false) {
    const slot = oldest(this.ghosts)
    show(slot, origin, bright ? .43 : .56, bright ? gold : echo, ink)
    slot.model.rotation.y = facing
    slot.model.material.uniforms.opacity.value = .8
  }

  pursue(origin: T.Vector3, facing: number, duration: number) {
    show(this.coneSlot, origin, duration, frost, jade)
    this.followPursuit(origin, facing)
  }

  followPursuit(origin: T.Vector3, facing: number) {
    this.cone.position.copy(origin).y += .89
    this.cone.rotation.set(Math.PI / 2, facing, 0, 'YXZ')
  }

  charge(origin: T.Vector3, progress: number) {
    this.shell.visible = progress > 0
    if (progress <= 0) return
    this.shell.position.copy(origin)
    this.shell.scale.setScalar(.57 + 2.75 * (1 - progress) ** 1.5)
    this.shell.material.uniforms.innerColor.value.copy(ivory)
    this.shell.material.uniforms.edgeColor.value.copy(jade)
    this.shell.material.uniforms.age.value = progress * .35
    this.shell.material.uniforms.opacity.value = .18 + progress * .36
  }

  clear() {
    for (const slot of this.ribbons) slot.fade = slot.serial = 0
    for (const slot of this.rings) slot.life = 0
    for (const slot of this.ghosts) slot.life = 0
    for (const slot of this.sparks) slot.life = 0
    this.coneSlot.life = 0
    for (const model of this.group.children) model.visible = false
  }

  update(dt: number) {
    for (const slot of this.ribbons) {
      if (!slot.core.model.visible) continue
      slot.fade -= dt
      slot.age += dt
      const opacity = Math.min(1, Math.max(0, slot.fade * 5.7))
      slot.core.model.visible = slot.fringe.model.visible = opacity > 0
      slot.core.model.material.uniforms.age.value = slot.fringe.model.material.uniforms.age.value = slot.age
      slot.core.model.material.uniforms.opacity.value = opacity
      slot.fringe.model.material.uniforms.opacity.value = opacity * .69
    }
    for (const slot of this.rings) {
      if (slot.life <= 0) continue
      slot.life -= dt
      slot.show()
    }
    this.tickTimed(this.ghosts, dt)
    this.tickTimed(this.sparks, dt)
    this.tickSlot(this.coneSlot, dt)
  }

  private tickTimed(slots: Timed[], dt: number) {
    for (const slot of slots) this.tickSlot(slot, dt)
  }

  private tickSlot(slot: Timed, dt: number) {
    if (!slot.model.visible) return
    slot.life -= dt
    slot.model.visible = slot.life > 0
    slot.model.material.uniforms.age.value = slot.duration - slot.life
    slot.model.material.uniforms.opacity.value = Math.max(0, Math.min(1, slot.life / slot.duration * 1.48))
  }
}
