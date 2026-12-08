import * as T from 'three'
import { height } from '../world/terrain'
import type { GroundArc } from '../game/technique-combat'
import { techniqueTune } from '../game/techniques'

export type BladeTone = 'default' | 'jade' | 'ember'
type Tint = keyof typeof colors
const colors = {
  jade: new T.Color(0.16, 3.15, 1.98),
  ember: new T.Color(4.2, 1.41, 0.24),
  gold: new T.Color(3.48, 2.24, 0.46),
  silver: new T.Color(1.44, 3.13, 4.25),
}
const ringSteps = 48
const along = new T.Vector3(), across = new T.Vector3(), up = new T.Vector3(0, 1, 0)
const depth = new T.Vector3(0, 0, 1), normal = new T.Vector3()
const point = new T.Vector3()
const vertex = `
varying vec2 ribbon;
void main() {
  ribbon = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`
const fragment = `
varying vec2 ribbon;
uniform vec3 tint;
uniform float strength, tapered;
void main() {
  float r = ribbon.y;
  float feather = mix(1.0, smoothstep(0.0, 0.13, min(ribbon.x, 1.0-ribbon.x)), tapered);
  float crest = 1.0 - smoothstep(0.025, 0.08, abs(r-.86));
  float wake = smoothstep(0.02, 0.62, r)*(1.0-smoothstep(.91,1.0,r));
  float streak = 1.0 - smoothstep(.015,.058, abs(r-.57 - .05*sin(ribbon.x*32.0)));
  float opacity = max(crest*.83, wake*.30 + streak*.22)*feather*strength;
  if (opacity < 0.012) discard;
  gl_FragColor = vec4(mix(tint,vec3(3.35,3.68,3.7),crest*.62),opacity);
}`

function ribbon(segments: number, tapered: boolean) {
  const geometry = new T.BufferGeometry()
  const points = new T.BufferAttribute(new Float32Array((segments + 1) * 6), 3)
    .setUsage(T.DynamicDrawUsage)
  const uv: number[] = [], index: number[] = []
  for (let i = 0; i <= segments; i++) {
    uv.push(i / segments, 0, i / segments, 1)
    if (i < segments) {
      const k = 2 * i
      index.push(k, k + 1, k + 3, k, k + 3, k + 2)
    }
  }
  geometry.setAttribute('position', points)
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setIndex(index)
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
    blending: T.AdditiveBlending,
    toneMapped: false,
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: {
      tint: { value: colors.silver.clone() },
      strength: { value: 0 },
      tapered: { value: Number(tapered) },
    },
  })
  const mesh = new T.Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.visible = false
  mesh.renderOrder = 4
  return { mesh, material, points }
}

function lightLine(size: number, color: T.Color) {
  const geo = new T.BufferGeometry()
  const points = new T.BufferAttribute(new Float32Array(size * 3), 3).setUsage(T.DynamicDrawUsage)
  geo.setAttribute('position', points)
  const material = new T.LineBasicMaterial({
    color, transparent: true, blending: T.AdditiveBlending, depthWrite: false,
  })
  const mesh = new T.LineSegments(geo, material)
  mesh.frustumCulled = false
  mesh.visible = false
  mesh.renderOrder = 5
  return { mesh, points, material }
}

// This low-poly silhouette is only drawn during windstep and dissolves in place.
const echoMaterial = new T.ShaderMaterial({
  uniforms: { fade: { value: 0 } },
  vertexShader: /* glsl */ `
    varying vec3 local;
    void main() {
      local = position;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform float fade;
    varying vec3 local;
    void main() {
      float current = .55 + .45 * sin(local.y * 23. - local.x * 5. + fade * 13.);
      float noise = fract(sin(dot(floor(local.xy * 29.), vec2(12.9898, 78.233))) * 43758.5453);
      float dissolve = smoothstep(.25, .6, noise * .46 + fade);
      gl_FragColor = vec4(mix(vec3(.04, 1.9, 1.2), vec3(.62, 2.7, 2.42), current), fade * dissolve * (.32 + .32 * current));
    }
  `,
  transparent: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true,
  blending: T.AdditiveBlending, toneMapped: false,
})

function cloakSilhouette() {
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute([
    0, 1.79, .08, -.2, 1.43, .15, .2, 1.43, .15,
    0, 1.79, .08, .2, 1.43, .15, .12, 1.43, -.16,
    0, 1.79, .08, .12, 1.43, -.16, -.12, 1.43, -.16,
    0, 1.79, .08, -.12, 1.43, -.16, -.2, 1.43, .15,
    -.27, 1.4, .05, .27, 1.4, .05, .55, .19, -.29,
    -.27, 1.4, .05, .55, .19, -.29, -.50, .25, -.30,
    -.27, 1.4, .05, -.5, .25, -.30, -.18, .51, .18,
    .27, 1.4, .05, .21, .51, .18, .55, .19, -.29,
  ], 3))
  return geometry
}

export class TechniqueEffects {
  readonly group = new T.Group()
  private rings = Array.from({ length: 5 }, () => ({
    ...ribbon(ringSteps, false), origin: new T.Vector3(), reach: 0, life: 0, length: 0,
  }))
  private waves = Array.from({ length: 4 }, () => ({
    ...ribbon(techniqueTune.wave.segments, true), arc: undefined as GroundArc | undefined, life: 0,
  }))
  private bolts = Array.from({ length: 4 }, () => ({
    ...ribbon(12, true), life: 0,
  }))
  private trail = lightLine(64, colors.jade)
  private ghostShape = cloakSilhouette()
  private echoes = Array.from({ length: 4 }, () => ({
    mesh: new T.Mesh(this.ghostShape, echoMaterial.clone()),
    life: 0, length: 0, power: 0,
  }))
  private time = 0

  constructor(scene: T.Object3D, private readonly ground = height) {
    for (const [entries, name] of [
      [this.rings, 'technique-ring'],
      [this.waves, 'whitewake-crescent'],
      [this.bolts, 'chainstar-bolt'],
      [this.echoes, 'windstep-afterimage'],
    ] as const) {
      for (const [index, entry] of entries.entries()) {
        entry.mesh.name = name + '-' + index
        entry.mesh.visible = false
        this.group.add(entry.mesh)
      }
    }
    this.trail.mesh.name = 'technique-blade-aura'
    this.group.add(this.trail.mesh)
    scene.add(this.group)
  }

  ring(origin: T.Vector3, radius: number, tint: Tint) {
    const slot = this.rings.find((item) => item.life <= 0) ??
      this.rings.reduce((a, b) => a.life < b.life ? a : b)
    slot.origin.copy(origin)
    slot.reach = radius
    slot.length = slot.life = tint === 'gold' ? 0.69 : .4
    slot.material.uniforms.tint.value.copy(colors[tint])
  }

  whitewake(arc: GroundArc, facing: number, vacuum = false) {
    const slot = this.waves.find((item) => item.arc === arc) ??
      this.waves.find((item) => item.life <= 0) ??
      this.waves.reduce((a, b) => a.life < b.life ? a : b)
    slot.arc = arc
    slot.life = 0.17
    slot.material.uniforms.tint.value.copy(vacuum ? colors.jade : colors.silver)
    const fx = Math.sin(facing), fz = Math.cos(facing)
    arc.front.forEach((front, i) => {
      const across = i * 2 / techniqueTune.wave.segments - 1
      const wake = .4 + (vacuum ? 1.74 : 1.15) * (1 - across * across)
      const x = front.x - fx * wake, z = front.z - fz * wake
      slot.points.setXYZ(2 * i, x, this.ground(x, z) + techniqueTune.wave.height, z)
      slot.points.setXYZ(2 * i + 1, front.x, front.y, front.z)
    })
    slot.points.needsUpdate = true
  }

  chain(from: T.Vector3, to: T.Vector3) {
    const slot = this.bolts.find((item) => item.life <= 0) ??
      this.bolts.reduce((a, b) => a.life < b.life ? a : b)
    slot.life = .32
    slot.material.uniforms.tint.value.copy(colors.jade)
    along.subVectors(to, from).normalize()
    across.crossVectors(along, up).normalize()
    for (let i = 0; i <= 12; i++) {
      const t = i / 12
      const taper = Math.sin(t * Math.PI)
      const noise = Math.sin(i * 3.8)
      point.lerpVectors(from, to, t).addScaledVector(across, noise * .38 * taper)
      point.y += taper * (.36 + noise * .25)
      for (let j = 0; j < 2; j++) {
        const edge = (j * 2 - 1) * (.06 + .14 * taper)
        slot.points.setXYZ(i * 2 + j, point.x + edge * across.x, point.y + edge, point.z + edge * across.z)
      }
    }
    slot.points.needsUpdate = true
  }

  ghost(origin: T.Vector3, facing: number, echo: boolean, duration = echo ? techniqueTune.echo.delay + .12 : .25) {
    const slot = this.echoes.find((item) => item.life <= 0) ??
      this.echoes.reduce((a, b) => a.life < b.life ? a : b)
    slot.mesh.position.copy(origin)
    slot.mesh.rotation.y = facing
    slot.length = slot.life = duration
    slot.power = echo ? 1 : .53
  }

  bladeAura(base: T.Vector3, tip: T.Vector3, tone: BladeTone | 'gold') {
    const trail = this.trail
    trail.mesh.visible = tone !== 'default' && base.distanceToSquared(tip) > .04
    if (!trail.mesh.visible || tone === 'default') return
    trail.material.color.copy(colors[tone])
    trail.material.opacity = .69 + .18 * Math.sin(this.time * 12)
    along.subVectors(tip, base).normalize()
    across.crossVectors(along, Math.abs(along.y) > .95 ? depth : up).normalize()
    normal.crossVectors(along, across).normalize()
    for (let strand = 0; strand < 2; strand++) {
      for (let i = 0; i < 16; i++) {
        for (let j = 0; j < 2; j++) {
          const t = (i + j) / 16
          const a = t * Math.PI * 3.8 - this.time * 15 + strand * Math.PI
          const radius = .032 + .065 * Math.sin(t * Math.PI)
          point.lerpVectors(base, tip, t)
            .addScaledVector(across, Math.cos(a) * radius)
            .addScaledVector(normal, Math.sin(a) * radius)
          trail.points.setXYZ(strand * 32 + i * 2 + j, point.x, point.y, point.z)
        }
      }
    }
    trail.points.needsUpdate = true
  }

  update(dt: number) {
    this.time += dt
    for (const ring of this.rings) {
      ring.life = Math.max(0, ring.life - dt)
      ring.mesh.visible = ring.life > 0
      if (!ring.mesh.visible) continue
      const fade = ring.life / ring.length
      const radius = ring.reach * (1 - .8 * fade ** 2.6)
      for (let i = 0; i <= ringSteps; i++) {
        const a = i * 2 * Math.PI / ringSteps
        for (let j = 0; j < 2; j++) {
          const length = Math.max(0, radius - (1 - j) * (.22 + .14 * (1 - fade)))
          const x = ring.origin.x + Math.sin(a) * length
          const z = ring.origin.z + Math.cos(a) * length
          ring.points.setXYZ(i * 2 + j, x, this.ground(x, z) + .075, z)
        }
      }
      ring.points.needsUpdate = true
      ring.material.uniforms.strength.value = fade ** .8
    }
    for (const wave of this.waves) {
      wave.life = Math.max(0, wave.life - dt)
      wave.mesh.visible = wave.life > 0
      if (wave.mesh.visible) wave.material.uniforms.strength.value = (wave.life / .17) ** 2
      else wave.arc = undefined
    }
    for (const bolt of this.bolts) {
      bolt.life = Math.max(0, bolt.life - dt)
      bolt.mesh.visible = bolt.life > 0
      bolt.material.uniforms.strength.value = Math.min(1, (bolt.life / .32) ** 1.18 * 1.4)
    }
    for (const ghost of this.echoes) {
      ghost.life = Math.max(0, ghost.life - dt)
      ghost.mesh.visible = ghost.life > 0
      if (!ghost.mesh.visible) continue
      const fade = ghost.life / ghost.length
      ghost.mesh.material.uniforms.fade.value = ghost.power * Math.min(1, fade * 1.4)
      ghost.mesh.scale.set(1 + .18 * (1 - fade), 1, 1)
    }
  }

  clear() {
    this.time = 0
    this.trail.mesh.visible = false
    for (const effect of [...this.echoes, ...this.rings, ...this.bolts, ...this.waves]) {
      effect.life = 0
      effect.mesh.visible = false
    }
    for (const wave of this.waves) wave.arc = undefined
  }
}
