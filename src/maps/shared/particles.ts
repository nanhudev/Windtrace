import * as T from 'three'
import { random } from './terrain'

type ParticleStyle = 'dust' | 'leaf' | 'snow' | 'water' | 'ember'
const indices: Record<ParticleStyle, number> = { dust: 0, leaf: 1, snow: 2, water: 3, ember: 4 }

export class Particles {
  private readonly count = 1250
  private cursor = 0
  private rng = random(691457)
  private readonly pos = new Float32Array(this.count * 3)
  private readonly velocity = new Float32Array(this.count * 3)
  private readonly color = new Float32Array(this.count * 3)
  private readonly style = new Float32Array(this.count * 4)
  private readonly alpha = new Float32Array(this.count)
  private readonly life = new Float32Array(this.count)
  private readonly fullLife = new Float32Array(this.count)
  private readonly geometry = new T.BufferGeometry()
  private readonly paint = new T.Color()
  readonly points: T.Points

  constructor(root: T.Group) {
    this.geometry.setAttribute('position', new T.BufferAttribute(this.pos, 3).setUsage(T.DynamicDrawUsage))
    this.geometry.setAttribute('tone', new T.BufferAttribute(this.color, 3).setUsage(T.DynamicDrawUsage))
    this.geometry.setAttribute('data', new T.BufferAttribute(this.style, 4).setUsage(T.DynamicDrawUsage))
    this.geometry.setAttribute('alpha', new T.BufferAttribute(this.alpha, 1).setUsage(T.DynamicDrawUsage))
    this.points = new T.Points(this.geometry, new T.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: `
        attribute vec3 tone;
        attribute vec4 data;
        attribute float alpha;
        varying vec4 vData;
        varying vec3 vTone;
        varying float vAlpha;
        void main() {
          vec4 eye = modelViewMatrix * vec4(position, 1.);
          gl_Position = projectionMatrix * eye;
          gl_PointSize = clamp(data.y * 650. / max(1., -eye.z), 1., 136.);
          vData = data; vTone = tone; vAlpha = alpha;
          if (alpha <= 0. || eye.z > -.06) gl_Position = vec4(2., 2., 2., 1.);
        }
      `,
      fragmentShader: `
        varying vec4 vData;
        varying vec3 vTone;
        varying float vAlpha;
        void main() {
          vec2 p = gl_PointCoord * 2. - 1.;
          float c = cos(vData.z), s = sin(vData.z);
          p = mat2(c, -s, s, c) * p;
          float kind = vData.x, a, spec = 1.;
          if (kind < .5) {
            a = pow(max(0., 1. - length(p)), 1.9);
          } else if (kind < 1.5) {
            a = 1. - smoothstep(.78, .92, abs(p.y) * 1.82 + abs(p.x) * .81);
            spec = .64 + .36 * sin(vData.z + p.x * 4.) + (1. - smoothstep(.01,.09,abs(p.y))) * .22;
          } else if (kind < 2.5) {
            a = 1. - smoothstep(.08, .92, length(p * vec2(.85, 4.1)));
          } else if (kind < 3.5) {
            a = 1. - smoothstep(.23, .92, length(p * vec2(2., 1.0)));
            spec = 1.45;
          } else {
            a = 1. - smoothstep(.05, .94, length(p));
            spec = 2.1;
          }
          gl_FragColor = vec4(vTone * spec, a * vAlpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    }))
    this.points.frustumCulled = false
    this.points.renderOrder = 12
    root.add(this.points)
  }
  spray(kind: ParticleStyle, at: T.Vector3, count: number, tint: string, spread: number, speed: number,
    duration: number, size: number, windX = 0, windZ = 0, lift = 0) {
    const type = indices[kind]
    this.paint.set(tint)
    for (let n = 0; n < count; n++) {
      const i = this.cursor++ % this.count, k = i * 3, s = i * 4
      const range = spread * Math.sqrt(this.rng()), angle = this.rng() * 6.28318
      const dx = Math.cos(angle), dz = Math.sin(angle)
      this.pos.set([at.x + dx * range, at.y + this.rng() * spread * .2, at.z + dz * range], k)
      this.velocity.set([dx * speed * this.rng() + windX, lift + this.rng() * speed, dz * speed * this.rng() + windZ], k)
      const bright = .62 + this.rng() * .62
      this.color.set([this.paint.r * bright, this.paint.g * bright, this.paint.b * bright], k)
      this.style.set([type, size * (.27 + this.rng() * .95), this.rng() * Math.PI, this.rng() * 2 - 1], s)
      if (type === 2) this.style[s + 2] = (Math.atan2(windZ, windX) * .15 + (this.rng() - .5) * .38) + .22
      this.life[i] = this.fullLife[i] = duration * (.45 + this.rng() * .55)
    }
  }
  update(dt: number) {
    for (let i = 0; i < this.count; i++) {
      if (this.life[i] <= 0) continue
      const k = i * 3, s = i * 4, type = this.style[s]
      this.life[i] -= dt
      const t = this.life[i] / this.fullLife[i]
      this.alpha[i] = Math.max(0, Math.min(t * 3, (1 - t) * 6)) * (type === 0 ? .40 : .84)
      this.pos[k] += this.velocity[k] * dt
      this.pos[k + 1] += this.velocity[k + 1] * dt
      this.pos[k + 2] += this.velocity[k + 2] * dt
      if (type === 1) {
        this.velocity[k + 1] = Math.max(-1.7, this.velocity[k + 1] - dt * 2.4)
        this.velocity[k] += Math.sin(this.life[i] * 4 + i) * dt * 2.5
        this.style[s + 2] += dt * this.style[s + 3] * 5
      } else if (type === 3) {
        this.velocity[k + 1] -= dt * 12
      } else if (type === 0) {
        this.velocity[k + 1] += dt * .13
        this.style[s + 1] += dt * .22
      }
    }
    for (const attribute of Object.values(this.geometry.attributes)) attribute.needsUpdate = true
  }
}

