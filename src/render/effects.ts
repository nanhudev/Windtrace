import { groundSun } from './daylight'
import * as T from 'three'
import { clamp } from '../core/config'
const V = () => new T.Vector3(),
  scratch = V(),
  up = new T.Vector3(0, 1, 0),
  tmp = new T.Object3D(),
  col = new T.Color()
type Particle = {
  home?: { from: T.Vector3; phase: number; last: boolean }
  p: T.Vector3
  v: T.Vector3
  t: number
  max: number
  size: number
  color: T.Color
}
type Trail = {
  a: T.Vector3
  b: T.Vector3
  t: number
  max: number
  seq: number
  gold: boolean
}
export class Effects {
  player = new T.Vector3()
  onAbsorb = () => {}
  private halo: T.LineLoop
  private haloTime = 0
  private highlight: T.Sprite
  private shineTime = 0
  private ring: T.LineLoop
  private ringTime = 0
  particles: Particle[] = []
  trails: Trail[] = []
  sparks: T.InstancedMesh
  ribbon: T.Mesh
  private geo = new T.BufferGeometry()
  private vertices = new Float32Array(6 * 3 * 100)
  private colors = new Float32Array(6 * 3 * 100)
  private marks = new Map<number, T.Sprite>()
  private shadows = new Map<number, T.Mesh>()
  private shadowMat: T.MeshBasicMaterial
  private flare: T.CanvasTexture
  private quad = new T.PlaneGeometry(1, 1)
  debug: T.LineSegments
  private debugGeo = new T.BufferGeometry()
  constructor(public scene: T.Scene) {
    const ringGeometry = new T.BufferGeometry().setFromPoints(
      Array.from({ length: 64 }, (_, j) => {
        const a = (j * 6.283185) / 64
        return new T.Vector3(
          Math.cos(a),
          Math.sin(a) * 0.83,
          0.035 * Math.sin(a * 3),
        )
      }),
    )
    this.ring = new T.LineLoop(
      ringGeometry,
      new T.LineBasicMaterial({
        color: new T.Color(3.5, 0.89, 0.14),
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
    )
    this.ring.visible = false
    this.ring.renderOrder = 4
    scene.add(this.ring)
    const spike = new T.BufferGeometry()
    spike.setAttribute(
      'position',
      new T.Float32BufferAttribute(
        [
          0, 1, 0, -0.16, 0, 0, 0, -1, 0, 0, 1, 0, 0, -1, 0, 0.16, 0, 0, 0, 1,
          0, 0, 0, 0.16, 0, -1, 0, 0, 1, 0, 0, -1, 0, 0, 0, -0.16,
        ],
        3,
      ),
    )
    this.sparks = new T.InstancedMesh(
      spike,
      new T.MeshBasicMaterial({
        color: 0xffffff,
        toneMapped: false,
        side: T.DoubleSide,
      }),
      360,
    )
    this.sparks.count = 0
    this.sparks.frustumCulled = false
    scene.add(this.sparks)
    this.geo.setAttribute(
      'position',
      new T.BufferAttribute(this.vertices, 3).setUsage(T.DynamicDrawUsage),
    )
    this.geo.setAttribute(
      'color',
      new T.BufferAttribute(this.colors, 3).setUsage(T.DynamicDrawUsage),
    )
    this.geo.setDrawRange(0, 0)
    this.ribbon = new T.Mesh(
      this.geo,
      new T.MeshBasicMaterial({
        vertexColors: true,
        side: T.DoubleSide,
        transparent: true,
        opacity: 0.69,
        blending: T.AdditiveBlending,
        depthWrite: false,
      }),
    )
    this.ribbon.frustumCulled = false
    this.ribbon.renderOrder = 3
    scene.add(this.ribbon)
    const tex = (draw: (c: CanvasRenderingContext2D) => void) => {
      const cv = document.createElement('canvas')
      cv.width = cv.height = 128
      const ctx = cv.getContext('2d')!
      draw(ctx)
      return new T.CanvasTexture(cv)
    }
    const blob = tex((c) => {
      const g = c.createRadialGradient(64, 64, 0, 64, 64, 62)
      g.addColorStop(0, 'rgba(21,29,22,.68)')
      g.addColorStop(0.4, 'rgba(22,31,24,.43)')
      g.addColorStop(1, 'rgba(22,32,25,0)')
      c.fillStyle = g
      c.fillRect(0, 0, 128, 128)
    })
    this.shadowMat = new T.MeshBasicMaterial({
      map: blob,
      transparent: true,
      opacity: 0.74,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
    this.flare = tex((c) => {
      c.translate(64, 64)
      const g = c.createRadialGradient(0, 0, 1, 0, 0, 59)
      g.addColorStop(0, 'white')
      g.addColorStop(0.12, '#ffedb0')
      g.addColorStop(0.28, 'rgba(255,154,54,.7)')
      g.addColorStop(1, 'rgba(255,105,35,0)')
      c.fillStyle = g
      c.fillRect(-64, -64, 128, 128)
      c.fillStyle = '#fff8d6'
      c.beginPath()
      c.moveTo(0, -60)
      c.lineTo(4, -5)
      c.lineTo(61, 0)
      c.lineTo(4, 4)
      c.lineTo(0, 56)
      c.lineTo(-4, 4)
      c.lineTo(-61, 0)
      c.lineTo(-4, -5)
      c.closePath()
      c.fill()
    })
    this.highlight = new T.Sprite(
      new T.SpriteMaterial({
        map: this.flare,
        color: new T.Color(2.4, 2.8, 3.3),
        blending: T.AdditiveBlending,
        depthWrite: false,
      }),
    )
    this.highlight.visible = false
    this.highlight.renderOrder = 5
    scene.add(this.highlight)
    this.halo = new T.LineLoop(
      new T.BufferGeometry().setFromPoints(
        Array.from({ length: 84 }, (_, i) => {
          const a = (i * 2 * Math.PI) / 84
          return new T.Vector3(Math.cos(a), 0.13 * Math.sin(a * 3), Math.sin(a))
        }),
      ),
      new T.LineBasicMaterial({
        color: new T.Color(2.5, 1.7, 0.42),
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
    )
    this.halo.visible = false
    scene.add(this.halo)
    this.debug = new T.LineSegments(
      this.debugGeo,
      new T.LineBasicMaterial({ color: 0x38ffff, depthTest: false }),
    )
    this.debug.frustumCulled = false
    this.debug.renderOrder = 8
    this.debug.visible = false
    scene.add(this.debug)
  }
  shadow(id: number, p: T.Vector3, ground: number, size: number) {
    let m = this.shadows.get(id)
    if (!m) {
      m = new T.Mesh(this.quad, this.shadowMat.clone())
      m.rotation.x = -Math.PI / 2
      m.renderOrder = 1
      this.scene.add(m)
      this.shadows.set(id, m)
    }
    m.position.set(p.x, ground + 0.047, p.z)
    const air = clamp(p.y - ground, 0, 2)
    ;(m.material as T.MeshBasicMaterial).opacity =
      (0.17 + 0.35 * groundSun(p.x, p.z)) * Math.exp(-1.1 * air)
    m.scale.set(size * (1 + 0.18 * air), size * 0.82 * (1 + 0.18 * air), 1)
    m.visible = p.y - ground < 2.4
  }
  warn(id: number, p: T.Vector3, strength: number) {
    let m = this.marks.get(id)
    if (!m) {
      if (strength <= 0) return
      m = new T.Sprite(
        new T.SpriteMaterial({
          map: this.flare,
          blending: T.AdditiveBlending,
          depthWrite: false,
          color: new T.Color(2.8, 1.5, 0.46),
        }),
      )
      m.renderOrder = 5
      this.scene.add(m)
      this.marks.set(id, m)
    }
    m.visible = strength > 0
    if (m.visible) {
      m.position.copy(p)
      m.scale.setScalar(0.45 + strength * 0.8)
      m.material.opacity = clamp(strength, 0, 1)
    }
  }
  hideShadow(id: number) {
    const m = this.shadows.get(id)
    if (m) m.visible = false
  }
  remove(id: number) {
    const mark = this.marks.get(id)
    if (mark) {
      mark.removeFromParent()
      mark.material.dispose()
      this.marks.delete(id)
    }
    const contact = this.shadows.get(id)
    if (contact) {
      ;(contact.material as T.Material).dispose()
      contact.removeFromParent()
    }
    this.shadows.delete(id)
  }
  burst(p: T.Vector3, n: number, power: number, gold: boolean) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2,
        vy = 0.1 + Math.random() * 0.86,
        sp = (1 + Math.random() * 5) * power,
        max = 0.14 + Math.random() * 0.31
      this.particles.push({
        p: p.clone(),
        v: new T.Vector3(Math.cos(a), vy, Math.sin(a)).multiplyScalar(sp),
        t: max,
        max,
        size: (0.045 + Math.random() * 0.12) * power,
        color: gold
          ? new T.Color(3.9, 1.1 + Math.random() * 1.5, 0.16)
          : new T.Color(1.4 + Math.random(), 1.15, 0.63),
      })
    }
  }
  trail(a: T.Vector3, b: T.Vector3, id: number, gold = false) {
    this.trails.push({
      a: a.clone(),
      b: b.clone(),
      seq: id,
      t: 0.092,
      max: 0.092,
      gold,
    })
    if (this.trails.length > 96) this.trails.shift()
  }
  clash(p: T.Vector3, yaw: number) {
    this.ringTime = 0.3
    this.ring.position.copy(p)
    this.ring.rotation.set(-0.33, yaw + 0.28, -0.49)
    this.ring.visible = true
  }
  glint(p: T.Vector3, seat: boolean) {
    this.shineTime = 0.12
    this.highlight.position.copy(p)
    this.highlight.material.color.setRGB(
      seat ? 2.8 : 2.1,
      seat ? 1.8 : 2.7,
      seat ? 0.75 : 3.4,
    )
  }
  absorb(from: T.Vector3, count: number) {
    for (let i = 0; i < count; i++) {
      const max = 0.48 + 0.06 * i
      this.particles.push({
        p: from.clone(),
        v: new T.Vector3(0, 1, 0),
        t: max,
        max,
        size: 0.068,
        color:
          i % 2 ? new T.Color(1.7, 1.24, 0.38) : new T.Color(0.36, 1.93, 1.54),
        home: { from: from.clone(), phase: i * 2.4, last: i === count - 1 },
      })
    }
  }
  levelUp() {
    this.haloTime = 0.66
  }
  resetField() {
    this.haloTime = this.shineTime = this.ringTime = 0
    this.update(0)
  }
  update(dt: number) {
    this.shineTime = Math.max(0, this.shineTime - dt)
    this.highlight.visible = this.shineTime > 0
    if (this.highlight.visible) {
      this.highlight.scale.setScalar(0.07 + (0.28 * this.shineTime) / 0.12)
      this.highlight.material.opacity = this.shineTime / 0.12
    }
    this.haloTime = Math.max(0, this.haloTime - dt)
    this.halo.visible = this.haloTime > 0
    if (this.halo.visible) {
      const u = 1 - this.haloTime / 0.66
      this.halo.position.copy(this.player)
      this.halo.position.y += 0.22 + u * 0.86
      this.halo.scale.setScalar(0.36 + 1.44 * Math.sqrt(u))
      ;(this.halo.material as T.LineBasicMaterial).opacity = 1 - u
    }
    this.ringTime = Math.max(0, this.ringTime - dt)
    this.ring.visible = this.ringTime > 0
    if (this.ring.visible) {
      const k = 1 - this.ringTime / 0.3
      this.ring.scale.setScalar(0.14 + 1.34 * Math.sqrt(k))
      ;(this.ring.material as T.LineBasicMaterial).opacity =
        (1 - k) * (1 - k) * 0.82
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const s = this.particles[i]
      s.t -= dt
      if (s.t <= 0) {
        if (s.home?.last) this.onAbsorb()
        this.particles.splice(i, 1)
        continue
      }
      if (s.home) {
        const u = 1 - s.t / s.max,
          arc = Math.sin(Math.PI * u),
          a = s.home.phase + u * 2
        scratch.copy(s.p)
        s.p.lerpVectors(s.home.from, this.player, u * u)
        s.p.y += u * u * 1.0 + arc * (0.5 + 0.12 * Math.sin(a))
        s.p.x += arc * 0.54 * Math.cos(a)
        s.p.z += arc * 0.54 * Math.sin(a)
        s.v
          .subVectors(s.p, scratch)
          .multiplyScalar(1 / Math.max(0.01, dt))
          .clampLength(0.1, 5)
        continue
      }
      s.p.addScaledVector(s.v, dt)
      s.v.y -= 11 * dt
      s.v.multiplyScalar(Math.exp(-2.6 * dt))
    }
    this.sparks.count = Math.min(this.particles.length, 360)
    for (let i = 0; i < this.sparks.count; i++) {
      const p = this.particles[i],
        s = p.size * (0.25 + (0.75 * p.t) / p.max)
      tmp.position.copy(p.p)
      tmp.quaternion.setFromUnitVectors(up, scratch.copy(p.v).normalize())
      tmp.scale.set(s, s * (1.8 + p.v.length() * 0.17), s)
      tmp.updateMatrix()
      this.sparks.setMatrixAt(i, tmp.matrix)
      this.sparks.setColorAt(i, p.color)
    }
    this.sparks.instanceMatrix.needsUpdate = true
    if (this.sparks.instanceColor) this.sparks.instanceColor.needsUpdate = true
    for (const x of this.trails) x.t -= dt
    while (this.trails.length && this.trails[0].t <= 0) this.trails.shift()
    let j = 0
    for (let i = 1; i < this.trails.length; i++) {
      const a = this.trails[i - 1],
        b = this.trails[i]
      if (a.seq !== b.seq) continue
      const k = Math.max(0, a.t / a.max)
      col.setRGB(
        (a.gold ? 2.8 : 0.45) * k,
        (a.gold ? 1.5 : 1.05) * k,
        (a.gold ? 0.24 : 1.04) * k,
      )
      for (const p of [a.a, a.b, b.b, a.a, b.b, b.a]) {
        p.toArray(this.vertices, j)
        col.toArray(this.colors, j)
        j += 3
      }
    }
    this.geo.setDrawRange(0, j / 3)
    this.geo.attributes.position.needsUpdate = true
    this.geo.attributes.color.needsUpdate = true
  }
  hitboxes(points: T.Vector3[]) {
    this.debug.visible = points.length > 0
    if (points.length) {
      this.debugGeo.setAttribute(
        'position',
        new T.Float32BufferAttribute(
          points.flatMap((p) => p.toArray()),
          3,
        ),
      )
      this.debugGeo.setDrawRange(0, points.length)
    }
  }
}
