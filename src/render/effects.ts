import { BladeTrails } from './blade-trails'
import { WindSlashWave } from './wind-slash-wave'
import { TechniqueEffects, type BladeTone } from './technique-effects'
import { groundSun } from './daylight'
import * as T from 'three'
import { WIND_SLASH_STAGE, clamp } from '../core/config'
const V = () => new T.Vector3(),
  scratch = V(),
  up = new T.Vector3(0, 1, 0),
  tmp = new T.Object3D(),
  tangent = V(),
  lift = V(),
  fleck = V()
const warningLead = 0.34
const warningTail = 0.14
const seamDuration = 0.29
type CutSeam = { sprite: T.Sprite; axis: T.Vector3; time: number }
type GroundContact = { center: T.Vector3; size: number; opacity: number }
const maxContacts = 32
type Particle = {
  home: { from: T.Vector3; phase: number; last: boolean; gilded: boolean }
  homing: boolean
  fromParry: boolean
  p: T.Vector3
  v: T.Vector3
  t: number
  max: number
  size: number
  color: T.Color
}
export class Effects {
  player = new T.Vector3()
  onAbsorb = (_gilded: boolean) => {}
  readonly techniques: TechniqueEffects
  private halo: T.LineLoop
  private haloTime = 0
  private highlight: T.Sprite
  private shineTime = 0
  private ring: T.LineLoop
  private ringTime = 0
  private particles: Particle[] = Array.from({ length: 360 }, () => ({
    p: V(), v: V(), color: new T.Color(), t: 0, max: 0, size: 0, homing: false, fromParry: false,
    home: { from: V(), phase: 0, last: false, gilded: false },
  }))
  private sparkCursor = 0
  private activeSparks = 0
  readonly trails = new BladeTrails()
  readonly windSlash = new WindSlashWave()
  sparks: T.InstancedMesh
  private marks = new Map<number, T.Sprite>()
  private warningFlare: T.CanvasTexture
  private warningCross: T.CanvasTexture
  private shadows = new Map<number, GroundContact>()
  private shadowBatch: T.InstancedMesh
  private shadowOpacity = new T.InstancedBufferAttribute(new Float32Array(maxContacts), 1)
  private flare: T.CanvasTexture
  private cutSeams: CutSeam[]
  private shockMesh = new T.RingGeometry(0.86, 1, 72)
  private shockwaves = Array.from({ length: 16 }, () => ({
    mesh: new T.Mesh(this.shockMesh, new T.MeshBasicMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide })),
    age: 0, radius: 0,
  }))
  private shockCursor = 0
  private waveShape: T.ShapeGeometry
  debug: T.LineSegments
  private debugGeo = new T.BufferGeometry()
  private debugPositions = new T.BufferAttribute(new Float32Array((6 + 26 * maxContacts) * 3), 3).setUsage(T.DynamicDrawUsage)
  private debugCount = 0
  constructor(public scene: T.Object3D) {
    this.techniques = new TechniqueEffects(scene)
    for (const { mesh } of this.shockwaves) {
      mesh.visible = false
      mesh.rotation.x = -Math.PI / 2
      scene.add(mesh)
    }
    const blade = new T.Shape()
    blade.moveTo(-1.12, -0.33)
    blade.quadraticCurveTo(-0.48, 0.92, 1.18, 0.28)
    blade.quadraticCurveTo(0.24, 0.64, -1.12, -0.33)
    this.waveShape = new T.ShapeGeometry(blade, 24)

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
    this.sparks.instanceColor = new T.InstancedBufferAttribute(new Float32Array(360 * 3), 3).setUsage(T.DynamicDrawUsage)
    this.sparks.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.sparks.count = 0
    this.sparks.frustumCulled = false
    scene.add(this.sparks)
    scene.add(this.trails.mesh)
    scene.add(this.windSlash.mesh)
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
    const shadowMat = new T.MeshBasicMaterial({
      map: blob,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
    shadowMat.onBeforeCompile = (shader) => {
      shader.vertexShader = 'attribute float contactOpacity; varying float contactAlpha;\n' +
        shader.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\ncontactAlpha = contactOpacity;')
      shader.fragmentShader = 'varying float contactAlpha;\n' +
        shader.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a *= contactAlpha;')
    }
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
    this.warningFlare = tex((c) => {
      c.translate(64, 64)
      c.save()
      c.scale(1, 0.58)
      const spill = c.createRadialGradient(0, 0, 0, 0, 0, 61)
      spill.addColorStop(0, 'rgba(255,158,65,0.75)')
      spill.addColorStop(0.43, 'rgba(249,121,40,0.25)')
      spill.addColorStop(1, 'rgba(239,99,25,0)')
      c.fillStyle = spill
      c.fillRect(-64, -64, 128, 128)
      c.restore()

      // A thin copper edge gives the bright core contrast against sunlit grass.
      const edge = c.createLinearGradient(-59, 0, 59, 0)
      edge.addColorStop(0, 'rgba(82,34,21,0)')
      edge.addColorStop(0.24, 'rgba(101,42,23,0.64)')
      edge.addColorStop(0.5, 'rgba(112,46,24,0.92)')
      edge.addColorStop(0.76, 'rgba(101,42,23,0.64)')
      edge.addColorStop(1, 'rgba(82,34,21,0)')
      c.fillStyle = edge
      c.beginPath()
      c.moveTo(-59, 0)
      c.quadraticCurveTo(-22, -3, 0, -13)
      c.quadraticCurveTo(22, -3, 59, 0)
      c.quadraticCurveTo(22, 3, 0, 13)
      c.quadraticCurveTo(-22, 3, -59, 0)
      c.fill()

      const light = c.createLinearGradient(-56, 0, 56, 0)
      light.addColorStop(0, 'rgba(255,131,56,0)')
      light.addColorStop(0.27, 'rgba(255,186,103,0.82)')
      light.addColorStop(0.5, '#fff6df')
      light.addColorStop(0.73, 'rgba(255,186,103,0.82)')
      light.addColorStop(1, 'rgba(255,131,56,0)')
      c.fillStyle = light
      c.beginPath()
      c.moveTo(-56, 0)
      c.quadraticCurveTo(-18, -2, 0, -8)
      c.quadraticCurveTo(18, -2, 56, 0)
      c.quadraticCurveTo(18, 2, 0, 8)
      c.quadraticCurveTo(-18, 2, -56, 0)
      c.fill()
    })
    this.warningFlare.name = 'Weapon tip warning'
    this.warningFlare.colorSpace = T.SRGBColorSpace
    this.warningCross = tex((c) => {
      const core = c.createRadialGradient(64, 64, 1, 64, 64, 59)
      core.addColorStop(0, 'rgba(255,255,255,0.97)')
      core.addColorStop(0.22, 'rgba(235,245,255,0.3)')
      core.addColorStop(0.70, 'rgba(218,238,255,0.06)')
      core.addColorStop(1, 'rgba(218,238,255,0)')
      c.fillStyle = core
      c.fillRect(0, 0, 128, 128)
      c.beginPath()
      c.moveTo(5, 64)
      c.quadraticCurveTo(58, 61, 64, 14)
      c.quadraticCurveTo(70, 61, 123, 64)
      c.quadraticCurveTo(70, 67, 64, 114)
      c.quadraticCurveTo(58, 67, 5, 64)
      c.lineWidth = 3.5
      c.strokeStyle = 'rgba(30,34,43,0.83)'
      c.stroke()
      c.fillStyle = '#ffffff'
      c.fill()
    })
    this.warningCross.name = 'White parry cross'
    this.warningCross.colorSpace = T.SRGBColorSpace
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
    const seamTexture = tex((c) => {
      c.translate(64, 64)
      c.save()
      c.scale(1, 0.47)
      const glow = c.createRadialGradient(0, 0, 0, 0, 0, 64)
      glow.addColorStop(0, 'rgba(180,132,255,.8)')
      glow.addColorStop(0.38, 'rgba(143,76,255,.42)')
      glow.addColorStop(1, 'rgba(99,58,217,0)')
      c.fillStyle = glow
      c.fillRect(-64, -64, 128, 128)
      c.restore()
      const edge = c.createLinearGradient(-64, 0, 64, 0)
      edge.addColorStop(0, 'rgba(121,61,217,0)')
      edge.addColorStop(0.3, '#d3adff')
      edge.addColorStop(0.5, 'white')
      edge.addColorStop(0.7, '#d3adff')
      edge.addColorStop(1, 'rgba(121,61,217,0)')
      c.fillStyle = edge
      c.beginPath()
      c.moveTo(-64, 0)
      c.quadraticCurveTo(-21, -2, 0, -6)
      c.quadraticCurveTo(19, -2, 64, 0)
      c.quadraticCurveTo(20, 2, 0, 5)
      c.quadraticCurveTo(-20, 2, -64, 0)
      c.fill()
    })
    seamTexture.colorSpace = T.SRGBColorSpace
    this.cutSeams = Array.from({ length: 5 }, (_, index) => {
      const axis = V()
      const sprite = new T.Sprite(
        new T.SpriteMaterial({
          map: seamTexture,
          color: new T.Color(2.85, 1.55, 4.60),
          blending: T.AdditiveBlending,
          depthWrite: false,
          depthTest: false,
          toneMapped: false,
        }),
      )
      sprite.name = 'wind-slash-seam-' + index
      sprite.visible = false
      sprite.renderOrder = 6
      sprite.onBeforeRender = (_, __, camera) => {
        scratch.copy(axis).transformDirection(camera.matrixWorldInverse)
        sprite.material.rotation = Math.atan2(scratch.y, scratch.x)
      }
      scene.add(sprite)
      return { sprite, axis, time: 0 }
    })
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
    this.debugGeo.setAttribute('position', this.debugPositions)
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
    if (p.y - ground >= 2.4) {
      this.hideShadow(id)
      return
    }
    let spot = this.shadows.get(id)
    if (!spot) {
      spot = { center: V(), size: 0, opacity: 0 }
      this.shadows.set(id, spot)
    }
    spot.center.set(p.x, ground + 0.047, p.z)
    const air = clamp(p.y - ground, 0, 2)
    spot.opacity = (0.17 + 0.35 * groundSun(p.x, p.z)) * Math.exp(-1.1 * air)
    spot.size = size * (1 + 0.18 * air)
  }
  warn(id: number, base: T.Vector3, tip: T.Vector3, secondsToCue: number, white: boolean, red = false) {
    let mark = this.marks.get(id)
    if (secondsToCue > warningLead || secondsToCue <= -warningTail) {
      if (mark) mark.visible = false
      return
    }
    if (!mark) {
      const edge = new T.Sprite(
        new T.SpriteMaterial({
          map: this.warningFlare,
          depthWrite: false,
        }),
      )
      const axis = V()
      edge.onBeforeRender = (_renderer, _scene, camera) => {
        axis.subVectors(tip, base).transformDirection(camera.matrixWorldInverse)
        if (axis.x * axis.x + axis.y * axis.y > 0.035)
          edge.material.rotation = Math.atan2(axis.y, axis.x)
      }
      edge.name = 'attack-warning-' + id
      edge.renderOrder = 5
      this.scene.add(edge)
      this.marks.set(id, edge)
      mark = edge
    }

    mark.visible = true
    mark.position.copy(tip)
    if (white) {
      const fade = clamp(1 + secondsToCue / warningTail, 0, 1)
      mark.material.map = this.warningCross
      mark.material.color.setRGB(1.5, 1.5, 1.5)
      mark.material.opacity = Math.sqrt(fade)
      mark.scale.set(0.80 + 0.18 * fade, 0.59 + 0.24 * fade, 1)
    } else {
      mark.material.map = this.warningFlare
      const progress = 1 - secondsToCue / warningLead
      mark.material.color.setRGB(
        1.12 + 0.50 * progress,
        (red ? 0.29 : 0.44) + 0.26 * progress,
        (red ? 0.15 : 0.23) + 0.09 * progress,
      )
      mark.material.opacity = 0.80 + 0.18 * progress
      mark.scale.set(0.76 + 0.14 * progress, 0.46 + 0.07 * progress, 1)
    }
  }
  hideShadow(id: number) {
    const spot = this.shadows.get(id)
    if (spot) spot.opacity = 0
  }
  remove(id: number) {
    const mark = this.marks.get(id)
    if (mark) {
      mark.removeFromParent()
      mark.material.dispose()
      this.marks.delete(id)
    }
    this.shadows.delete(id)
  }
  warmTextures(renderer: T.WebGLRenderer) {
    renderer.initTexture(this.warningFlare)
    renderer.initTexture(this.warningCross)
    renderer.initTexture(this.flare)
    for (const seam of this.cutSeams) renderer.initTexture(seam.sprite.material.map!)
  }
  private spark(where: T.Vector3, life: number, size: number) {
    let index = this.sparkCursor
    if (this.activeSparks < this.particles.length) {
      while (this.particles[index].t > 0) index = (index + 1) % this.particles.length
      this.activeSparks++
    }
    this.sparkCursor = (index + 1) % this.particles.length
    const p = this.particles[index]
    p.t = p.max = life
    p.p.copy(where)
    p.size = size
    p.homing = p.fromParry = false
    return p
  }

  whiteSparks(point: T.Vector3, count: number) {
    this.burst(point, count, 0.78, false, true)
  }
  windStep(at: T.Vector3, direction: T.Vector3, jade = false) {
    for (let i = 0; i < 24; i++) {
      const side = (Math.random() - 0.5) * 3.8
      const life = 0.17 + Math.random() * 0.21
      const p = this.spark(at, life, .026 + Math.random() * .041)
      p.p.addScaledVector(up, .15).addScaledVector(direction, Math.random() * .5)
      p.v.set(direction.z * side, 1.3 + Math.random(), -direction.x * side)
        .addScaledVector(direction, -1.4 - Math.random() * 3.5)
      if (jade) p.color.setRGB(.25, 2.9, 1.95)
      else p.color.setRGB(.84, 1.25, .94)
    }
  }
  burst(p: T.Vector3, n: number, power: number, gold: boolean, white = false) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2,
        vy = 0.1 + Math.random() * 0.86,
        sp = (1 + Math.random() * 5) * power,
        max = 0.14 + Math.random() * 0.31
      const item = this.spark(p, max, (.045 + Math.random() * .12) * power)
      item.fromParry = gold
      item.v.set(Math.cos(a), vy, Math.sin(a)).multiplyScalar(sp)
      if (gold) item.color.setRGB(3.9, 1.1 + Math.random() * 1.5, .16)
      else if (white) item.color.setRGB(2.45, 2.68, 2.8)
      else item.color.setRGB(1.4 + Math.random(), 1.15, .63)
    }
  }
  dust(p: T.Vector3, n: number, strength = 1, tint = 0x997d59) {
    const count = Math.min(n, Math.max(0, 340 - this.activeSparks))
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2, r = Math.random() * 0.48
      const life = 0.36 + Math.random() * 0.34
      const x = Math.sin(angle), z = Math.cos(angle)
      const item = this.spark(p, life, (.074 + Math.random() * .10) * strength)
      item.p.set(p.x + x * r, p.y + .085 + .03 * Math.random(), p.z + z * r)
      item.v.set(x * 1.37, 1.2 + Math.random() * 1.48, z * 1.37).multiplyScalar(strength)
      item.color.setHex(tint).multiplyScalar(.8 + Math.random() * .46)
    }
  }
  shock(p: T.Vector3, radius: number, tint: number) {
    const wave = this.shockwaves.find(slot => !slot.mesh.visible) ?? this.shockwaves[this.shockCursor]
    this.shockCursor = (this.shockCursor + 1) % this.shockwaves.length
    const { mesh } = wave
    wave.age = 0
    wave.radius = radius
    mesh.material.color.setHex(tint)
    mesh.material.opacity = .68
    mesh.position.copy(p).y += 0.045
    mesh.scale.setScalar(0.25)
    mesh.visible = true
    this.dust(p, 24, 1.4)
  }
  private arrowShape = (() => {
    const g = new T.BufferGeometry()
    const p = [0,0,.46,-.087,0,-.03,0,0,-1.2,.087,0,-.03,0,-.087,-.03,0,.087,-.03]
    g.setAttribute('position',new T.Float32BufferAttribute(p,3))
    g.setIndex([0,1,2,0,2,3,0,4,2,0,2,5])
    return g
  })()
  crescent(arrow = false) {
    const mesh = new T.Mesh(arrow ? this.arrowShape : this.waveShape, new T.MeshBasicMaterial({
      color: arrow ? new T.Color(.48,2.25,1.53) : new T.Color(2.9,0.34,0.12), transparent: true,
      blending: T.AdditiveBlending, side: T.DoubleSide, depthWrite: false,
    }))
    this.scene.add(mesh)
    return mesh
  }
  bladeTrace(
    root: T.Vector3,
    tip: T.Vector3,
    prevTip: T.Vector3,
    id: number,
    stage: number,
    tone: BladeTone = 'default',
  ) {
    if (!this.trails.add(root, tip, id, stage, tone)) return
    tangent.subVectors(tip, prevTip)
    if (tangent.lengthSq() < 0.003) return
    tangent.normalize()
    for (let i = 0; i < (stage >= 2 ? 2 : 1); i++) {
      const life = 0.11 + Math.random() * 0.12
      const p = this.spark(fleck.lerpVectors(root, tip, .74 + Math.random() * .25), life, .034 + Math.random() * .025)
      p.v.copy(tangent).multiplyScalar(1.7 + Math.random() * 2).addScaledVector(up, .4 + Math.random())
      if (tone === 'ember') p.color.setRGB(4.4, 1.43, .25)
      else if (tone === 'jade') p.color.setRGB(.19, 3.5, 1.94)
      else if (stage === WIND_SLASH_STAGE) p.color.setRGB(1.72, .66, 3.92)
      else if (stage === 3 || (stage === 2 && i === 1)) p.color.setRGB(3.5, 1.7, .45)
      else p.color.setRGB(.84, 2.5, 2.65)
    }
  }
  slashContact(
    point: T.Vector3,
    before: T.Vector3,
    after: T.Vector3,
    stage: number,
    lethal: boolean,
    execute: boolean,
    tone: BladeTone = 'default',
  ) {
    tangent.subVectors(after, before)
    if (tangent.lengthSq() < 1e-7) tangent.set(1, 0, 0)
    tangent.normalize()
    lift.crossVectors(tangent, up)
    if (lift.lengthSq() < 0.001) lift.set(1, 0, 0)
    lift.normalize()
    const windSlash = stage === WIND_SLASH_STAGE
    const count = execute ? 38 : lethal || stage >= 2 ? 22 : 13
    for (let i = 0; i < count; i++) {
      const life = 0.12 + Math.random() * (execute ? 0.34 : 0.2),
        speed = (2.2 + Math.random() * 5.1) * (windSlash ? 1.42 : 1)
      const velocity = fleck.copy(tangent)
        .multiplyScalar(speed * (i % 5 === 0 ? -0.54 : 1))
        .addScaledVector(lift, (Math.random() - 0.5) * (windSlash ? 2.05 : 3.4))
        .addScaledVector(up, 0.65 + Math.random() * (windSlash ? 1.3 : 3))
      const p = this.spark(point, life, .043 + Math.random() * (execute ? .083 : .069))
      p.v.copy(velocity)
      if (tone === 'ember') p.color.setRGB(4.3, 1.55, .27)
      else if (tone === 'jade') p.color.setRGB(.32, 3.42, 2.35)
      else if (windSlash) p.color.setRGB(2.18, .76 + Math.random() * .83, 4.12)
      else if (stage === 3 || i % 4 === 0) p.color.setRGB(3.6, 1.64, .38)
      else p.color.setRGB(1.78, 2.15 + Math.random(), 2.85)
    }
    this.glint(point, stage === 3)
    if (execute) {
      const seam = this.cutSeams.reduce((a, b) => a.time <= b.time ? a : b)
      seam.time = seamDuration
      seam.axis.copy(tangent)
      seam.sprite.position.copy(point).lerp(this.player, 0.06)
    }
  }
  clash(p: T.Vector3, yaw: number) {
    this.ringTime = 0.3
    this.ring.position.copy(p)
    this.ring.rotation.set(-0.33, yaw + 0.28, -0.49)
    this.ring.visible = true
  }
  startWindSlash(origin: T.Vector3, facing: number, tone: BladeTone = 'default') {
    this.windSlash.start(origin, facing, tone)
    this.ringTime = Math.min(this.ringTime, 0.055)
    for (const particle of this.particles)
      if (particle.t > 0 && particle.fromParry) particle.t = Math.min(particle.t, 0.04)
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
  absorb(from: T.Vector3, count: number, gilded = false) {
    for (let i = 0; i < count; i++) {
      const max = 0.48 + 0.06 * i
      const p = this.spark(from, max, gilded ? .10 : .068)
      p.v.set(0, 1, 0)
      p.homing = true
      p.home.from.copy(from)
      p.home.phase = i * 2.4
      p.home.last = i === count - 1
      p.home.gilded = gilded
      if (gilded) p.color.setRGB(3.84, 2.38, .45)
      else if (i % 2) p.color.setRGB(1.7, 1.24, .38)
      else p.color.setRGB(.36, 1.93, 1.54)
    }
  }
  levelUp() {
    this.haloTime = 0.66
    for (let j = 0; j < 25; j++) {
      const angle = j * 2.39996, radius = Math.sqrt(j / 25) * 1.4, life = .36 + Math.random() * .24
      const x = Math.cos(angle), z = Math.sin(angle)
      const p = this.spark(this.player, life, .044 + Math.random() * .055)
      p.p.set(p.p.x + x * radius, p.p.y + .19, p.p.z + z * radius)
      p.v.set(x * .79, 3.3 + Math.random() * 2.5, z * .79)
      p.color.setRGB(3.6, 2.32 + Math.random() * .55, .42)
    }
  }
  resetField() {
    this.haloTime = this.shineTime = this.ringTime = 0
    this.activeSparks = this.sparkCursor = 0
    for (const p of this.particles) p.t = 0
    this.windSlash.clear()
    this.techniques.clear()
    this.shadows.clear()
    for (const seam of this.cutSeams) seam.time = 0
    for (const { mesh } of this.shockwaves) mesh.visible = false
    this.shockCursor = 0
    this.update(0)
  }
  update(dt: number) {
    for (const wave of this.shockwaves) {
      if (!wave.mesh.visible) continue
      wave.age += dt
      if (wave.age >= 0.46) wave.mesh.visible = false
      else {
        const remaining = 1 - wave.age / 0.46
        wave.mesh.material.opacity = 0.68 * remaining
        wave.mesh.scale.setScalar(wave.radius * (1 - remaining ** 2))
      }
    }
    this.windSlash.update(dt)
    this.techniques.update(dt)
    let contacts = 0
    tmp.quaternion.identity()
    for (const spot of this.shadows.values()) {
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
    for (const seam of this.cutSeams) {
      seam.time = Math.max(0, seam.time - dt)
      seam.sprite.visible = seam.time > 0
      if (!seam.sprite.visible) continue
      const fade = seam.time / seamDuration
      seam.sprite.scale.set(2.75 + (1 - fade) * 0.39, 0.73 * fade, 1)
      seam.sprite.material.opacity = fade * 0.83
    }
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

    const drag = Math.exp(-2.6 * dt)
    for (const s of this.particles) {
      if (s.t <= 0) continue
      s.t -= dt
      if (s.t <= 0) {
        if (s.homing && s.home.last) this.onAbsorb(s.home.gilded)
        this.activeSparks--
        continue
      }
      if (s.homing) {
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
      s.v.multiplyScalar(drag)
    }
    this.trails.update(dt)
  }
  present() {
    this.sparks.visible = this.activeSparks > 0
    this.sparks.count = this.activeSparks
    if (!this.activeSparks) return
    let i = 0
    for (const p of this.particles) {
      if (p.t <= 0) continue
      const s = p.size * (.25 + .75 * p.t / p.max)
      tmp.position.copy(p.p)
      tmp.quaternion.setFromUnitVectors(up, scratch.copy(p.v).normalize())
      tmp.scale.set(s, s * (1.8 + p.v.length() * 0.17), s)
      tmp.updateMatrix()
      this.sparks.setMatrixAt(i, tmp.matrix)
      this.sparks.setColorAt(i++, p.color)
    }
    const matrix = this.sparks.instanceMatrix, color = this.sparks.instanceColor!
    matrix.clearUpdateRanges()
    color.clearUpdateRanges()
    matrix.addUpdateRange(0, i * 16)
    color.addUpdateRange(0, i * 3)
    matrix.needsUpdate = color.needsUpdate = true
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
