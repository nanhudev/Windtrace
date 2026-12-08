import {
  BufferAttribute, Color, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry,
  Mesh, Object3D, PlaneGeometry, ShaderMaterial, Vector2, Vector3, type PerspectiveCamera,
} from 'three'
import { TUNE, clamp } from '../core/config'
import type { Enemy } from '../actors/enemy'
import { impactProfiles, type ImpactKind } from '../game/impact'

const warm = new Color().setRGB(1.58, 0.51, 0.15)
const pearl = new Color().setRGB(1.52, 1.52, 1.52)
const crimson = new Color().setRGB(0.97, 0.034, 0.05)
const paleGold = new Color().setRGB(1.16, 0.80, 0.38)
const ember = new Color().setRGB(1.84, 0.56, 0.14)
const cyan = new Color().setRGB(0.22, 1.52, 1.58)
const steel = new Color().setRGB(0.89, 0.70, 0.45)
const arrow = new Color().setRGB(0.50, 1.35, 1.14)
const violet = new Color().setRGB(1.04, 0.55, 1.53)
const palette = [paleGold, cyan, ember, steel, new Color().setRGB(1.32, 1.18, 0.87)]
const empty = new Vector3()
const impactColors = {
  light: new Color().setRGB(1.66, 1.26, .76),
  kill: paleGold,
  heavy: new Color().setRGB(2.05, .92, .34),
  iai: new Color().setRGB(2.66, 1.24, .44),
  break: ember,
  parry: new Color().setRGB(3.2, 2.55, 1.54),
  execute: new Color().setRGB(2.9, .73, .18),
} as const

const vertex = `
varying vec2 p;
uniform int space;
uniform vec2 size, center;
uniform vec3 axis;
void main() {
  p = position.xy;
  vec2 v = p * size;
  if (space == 2) {
    vec2 t = axis.xy;
    gl_Position = vec4(center + vec2(t.x*v.x-t.y*v.y,t.y*v.x+t.x*v.y),0.,1.);
  } else if (space == 1) {
    vec4 origin = modelViewMatrix * vec4(0., 0., 0., 1.);
    vec2 d = (viewMatrix * vec4(axis,0.)).xy;
    vec2 t = length(d) > .075 ? normalize(d) : vec2(1.,0.);
    origin.xy += vec2(t.x*v.x-t.y*v.y,t.y*v.x+t.x*v.y);
    gl_Position = projectionMatrix * origin;
  } else {
    gl_Position = projectionMatrix * modelViewMatrix * vec4(v,0.,1.);
  }
}
`
const shapes = `
varying vec2 p;
uniform int mode;
uniform float progress, opacity, clock;
uniform vec3 tint;
float stroke(float d, float w) {
  return 1. - smoothstep(w, w + max(.004, fwidth(d)), d);
}
float ring(float r, float center, float width) {
  return stroke(abs(r-center),width);
}
void main() {
  vec2 a = abs(p);
  float r = length(p);
  float ang = atan(p.y,p.x);
  float alpha = 0.;
  vec3 color = tint;
  if (mode == 0 || mode == 1) {
    float h = .15*pow(max(0.,1.-a.x), 2.) + .018;
    float warmLine = stroke(a.y, h) * (1.-smoothstep(.54,1.,a.x));
    float whiteLine = max(warmLine,stroke(a.x,.135*pow(max(0.,1.-a.y),2.)+.013)
      * (1.-smoothstep(.52,.94,a.y)));
    float core = mode == 1 ? whiteLine : warmLine;
    float border = max(stroke(a.y,h+.042)*(1.-smoothstep(.66,1.,a.x)),
      mode == 1 ? stroke(a.x,.148*pow(max(0.,1.-a.y),2.)+.044)*(1.-smoothstep(.60,.97,a.y)) : 0.);
    float halo = exp(-dot(p*vec2(1.5,2.8),p*vec2(1.5,2.8))*4.)
      * (1.-smoothstep(.74,1.,r));
    alpha = max(core,max(border*.77,halo*.33));
    color = mix(vec3(.09,.046,.038), mix(tint,vec3(1.34),.33*halo), max(core,halo*.65));
  } else if (mode == 2) {
    float warn = .7 + .22*sin(clock*9. + progress*3.);
    float etched = .73 + .27*cos(ang*16.);
    alpha = max(ring(r,.88,.023)*etched,
      max(ring(r,.72+.10*progress,.016)*warn,ring(r,.63+.24*fract(clock*1.15),.009)*.48));
    alpha = max(alpha, max(0.,1.-r)*.20 + ring(r,.87,.066)*.27);
  } else if (mode == 3) {
    float bearing = fract((ang + 1.5707963) / 6.2831853 + 1.);
    float fill = 1. - smoothstep(progress,progress + .016,bearing);
    float marks = .78 + .22 * smoothstep(.11,.18,fract(bearing*8.));
    alpha = ring(r,.83,.013) * marks * mix(.17, .89, fill);
    alpha += ring(r,.90,.004) * .48 * fill;
  } else if (mode == 4 || mode == 5) {
    float d = a.x + a.y;
    alpha = stroke(abs(d-.77),.040) + .48*stroke(abs(d-.91),.009);
    if (mode == 5) {
      alpha += .44*(1.-smoothstep(.0,.39,d)) + .32*ring(r,.58,.013);
      color = mix(tint,vec3(1.84,1.20,.42),.5+.48*(1.-progress)*sin(clock*7.));
    } else alpha += .62*(1.-smoothstep(.02,.18,d));
  } else if (mode == 6) {
    float arc = p.y + .43 - .72 * p.x * p.x;
    float extent = 1.-smoothstep(.66,.99,a.x);
    alpha = (stroke(abs(arc),.036) + .28*stroke(abs(arc),.12)) * extent;
    color = mix(vec3(.14,.04,.03),tint,stroke(abs(arc),.046));
  } else if (mode == 7) {
    float front = .33 + .57*sqrt(progress);
    float thin = ring(r,front,.017);
    float waves = ring(r,front-.085,.013)*.34 + ring(r,front,.05)*.24;
    alpha = (thin+waves)*(.77+.23*cos(ang*9. + clock*3.))*(1.-progress);
  } else if (mode == 8) {
    float outer = ring(length(vec2(p.x, p.y*.82 + .43)),1.03,.13);
    alpha = outer*smoothstep(-.35,-.11,p.y)*(1.-smoothstep(.72, .98,a.x));
  } else {
    float tip = abs(a.x - (.85-p.y)*.18);
    float body = stroke(a.x,.13)*(1.-smoothstep(.12,.97,r));
    alpha = max(body,stroke(tip,.05)*smoothstep(.08,.34,p.y)*(1.-smoothstep(.88,.99,p.y)));
    alpha *= 1.-smoothstep(.78,1.,r);
  }
  alpha *= opacity;
  if (alpha < .012) discard;
  gl_FragColor = vec4(color,clamp(alpha,0.,1.));
}
`

type Mark = Mesh<PlaneGeometry, ShaderMaterial>
type Cue = { owner: number; mesh: Mark; white: boolean; strength: number }
type Impact = { mesh: Mark; age: number; radius: number }

const sparkVertex = `
attribute vec3 source, launch, hue;
attribute vec2 timing;
uniform float clock;
varying vec2 p;
varying vec3 color;
varying float fade;
void main() {
  float t = clock-timing.x;
  if (t < 0. || t >= timing.y) { gl_Position=vec4(2.,2.,2.,1.); return; }
  fade = 1.-t/timing.y;
  p = position.xy;
  color = hue;
  vec3 origin = source + launch*t + vec3(0.,-3.2*t*t,0.);
  vec4 mv = viewMatrix*vec4(origin,1.);
  vec2 v = normalize((viewMatrix*vec4(launch+vec3(0.,-6.4*t,0.),0.)).xy+vec2(.0001));
  mv.xy += v*p.x*(.08+.22*fade) + vec2(-v.y,v.x)*p.y*(.012+.012*fade);
  gl_Position = projectionMatrix*mv;
}
`
const sparkFragment = `
varying vec2 p;
varying vec3 color;
varying float fade;
void main() {
  float shape = max(0.,1.-abs(p.x)-abs(p.y)*.89);
  float alpha = smoothstep(0.,.39,shape)*fade;
  if (alpha < .015) discard;
  gl_FragColor=vec4(color,alpha);
}
`

export class CombatSignals {
  private quad = new PlaneGeometry(2, 2)
  private cues: Cue[]
  private postures: Mark[]
  private finishers: Mark[]
  private edges: Mark[]
  private impacts: Impact[]
  private projectiles: Mark[]
  private lock: Mark
  private time = 0
  private reduced = false
  private direction = new Vector3()
  private anchor = new Vector3()
  private view = new Vector3()
  private screen = new Vector3()
  private sparkSources = new InstancedBufferAttribute(new Float32Array(108 * 3), 3)
  private sparkDirections = new InstancedBufferAttribute(new Float32Array(108 * 3), 3)
  private sparkColors = new InstancedBufferAttribute(new Float32Array(108 * 3), 3)
  private sparkTimes = new InstancedBufferAttribute(new Float32Array(108 * 2), 2)
  private sparkCursor = 0
  private sparkEnd = 0
  private sparkMesh: Mesh<InstancedBufferGeometry, ShaderMaterial>

  constructor(scene: Object3D) {
    this.cues = Array.from({ length: 20 }, () => ({ owner: 0, mesh: this.create(scene), white: false, strength: 0 }))
    this.postures = Array.from({ length: 16 }, () => this.create(scene))
    this.finishers = Array.from({ length: 8 }, (_, slot) => {
      const marker = this.create(scene, false)
      marker.name = 'combat-finisher-' + slot
      return marker
    })
    this.edges = Array.from({ length: 4 }, () => this.create(scene, false))
    this.impacts = Array.from({ length: 8 }, () => ({ mesh: this.create(scene), age: 1, radius: 1 }))
    this.projectiles = Array.from({ length: 8 }, () => this.create(scene))
    this.lock = this.create(scene, false)
    this.lock.name = 'combat-lock-diamond'
    const geometry = new InstancedBufferGeometry()
    geometry.setIndex(this.quad.index)
    geometry.setAttribute('position', this.quad.getAttribute('position') as BufferAttribute)
    geometry.setAttribute('source', this.sparkSources)
    geometry.setAttribute('launch', this.sparkDirections)
    geometry.setAttribute('hue', this.sparkColors)
    geometry.setAttribute('timing', this.sparkTimes)
    geometry.instanceCount = 108
    this.sparkMesh = new Mesh(geometry, new ShaderMaterial({
      vertexShader: sparkVertex, fragmentShader: sparkFragment,
      uniforms: { clock: { value: 0 } }, transparent: true, depthWrite: false, toneMapped: false, side: DoubleSide,
    }))
    this.sparkMesh.frustumCulled = false
    this.sparkMesh.visible = false
    this.sparkMesh.renderOrder = 7
    scene.add(this.sparkMesh)
  }

  private create(scene: Object3D, depthTest = true): Mark {
    const mesh = new Mesh(this.quad, new ShaderMaterial({
      vertexShader: vertex, fragmentShader: shapes, transparent: true,
      depthTest, depthWrite: false, side: DoubleSide, toneMapped: false,
      uniforms: {
        space: { value: 0 }, mode: { value: 0 }, size: { value: new Vector2() },
        center: { value: new Vector2() }, axis: { value: new Vector3(1,0,0) },
        tint: { value: new Color() }, progress: { value: 0 }, opacity: { value: 0 }, clock: { value: 0 },
      },
    }))
    mesh.visible = false
    mesh.frustumCulled = false
    mesh.renderOrder = depthTest ? 5 : 8
    scene.add(mesh)
    return mesh
  }

  private style(mesh: Mark, mode: number, space: number, tint: Color, x: number, y: number, opacity: number, progress = 0) {
    const { uniforms } = mesh.material
    uniforms.mode.value = mode
    uniforms.space.value = space
    uniforms.tint.value.copy(tint)
    uniforms.size.value.set(x, y)
    uniforms.opacity.value = opacity
    uniforms.progress.value = progress
    uniforms.clock.value = this.time
    mesh.visible = true
  }

  private slot(id: number) {
    let free: Cue | undefined
    for (const cue of this.cues) {
      if (cue.owner === id) return cue
      if (cue.owner === 0) free ??= cue
    }
    if (free) free.owner = id
    return free
  }

  marker(id: number) {
    for (const cue of this.cues)
      if (cue.owner === id && cue.mesh.visible) return cue.mesh
    return undefined
  }

  clearCue(id: number) {
    for (const cue of this.cues) if (cue.owner === id) {
      cue.mesh.visible = false
      cue.owner = 0
      return
    }
  }

  warn(id: number, base: Vector3, tip: Vector3, seconds: number, white: boolean, heavy: boolean) {
    if (seconds > 0.34 || seconds <= -0.14) {
      this.clearCue(id)
      return
    }
    const cue = this.slot(id)
    if (!cue) return
    const mesh = cue.mesh
    const fade = white ? Math.sqrt(clamp(1 + seconds / 0.14, 0, 1)) : 1
    const progress = clamp(1 - seconds / 0.34, 0, 1)
    cue.white = white
    cue.strength = fade
    mesh.position.copy(tip)
    mesh.material.uniforms.axis.value.subVectors(tip, base)
    this.style(mesh, white ? 1 : 0, 1, white ? pearl : heavy ? ember : warm,
      white ? 0.49 : 0.41 + 0.08 * progress, white ? 0.42 : 0.28,
      white ? 0.96 * fade : 0.83 + 0.16 * progress, progress)
  }

  danger(id: number, foot: Vector3, progress: number, radius: number) {
    const cue = this.slot(id)
    if (!cue) return
    cue.white = false
    cue.strength = progress
    cue.mesh.position.copy(foot).y += 0.085
    cue.mesh.rotation.set(-Math.PI / 2, 0, 0)
    this.style(cue.mesh, 2, 0, crimson, radius, radius, 0.67 + 0.29 * progress, progress)
  }

  impact(at: Vector3, forward: Vector3, kind: 0 | 1 | 2 | 3 | 4) {
    const color = palette[kind]
    if (kind < 3) this.shock(at, kind === 0 ? 1.83 : kind === 1 ? 1.65 : 1.03, color)
    this.spray(at, forward, color, kind >= 3 ? 8 : 16, .83, 4.6, kind < 3)
  }

  weaponImpact(at: Vector3, forward: Vector3, kind: ImpactKind) {
    const profile = impactProfiles[kind], color = impactColors[kind]
    if (profile.ring > 0) this.shock(at, profile.ring, color)
    this.spray(at, forward, color, profile.sparks, profile.spread, profile.speed, kind === 'parry' || kind === 'break')
  }

  private spray(at: Vector3, forward: Vector3, color: Color, amount: number, spread: number, speed: number, clash: boolean) {
    const heading = Math.atan2(forward.x, forward.z)
    const count = this.reduced ? Math.min(8, amount) : amount
    const brightness = this.reduced ? .56 : 1
    for (let j = 0; j < count; j++) {
      const index = this.sparkCursor++ % 108
      const angle = heading + Math.sin(j * 2.4) * spread + (clash && j % 2 ? 2.35 : 0)
      const velocity = speed * (.61 + (j % 7) * .115)
      const life = .15 + (j % 6) * .025 + (clash ? .06 : 0)
      this.sparkSources.setXYZ(index, at.x, at.y, at.z)
      this.sparkDirections.setXYZ(index, Math.sin(angle) * velocity,
        .33 + (j % 7) * .38 + forward.y * velocity * .20, Math.cos(angle) * velocity)
      this.sparkColors.setXYZ(index, color.r * brightness, color.g * brightness, color.b * brightness)
      this.sparkTimes.setXY(index, this.time, life)
      this.sparkEnd = Math.max(this.sparkEnd, this.time + life)
    }
    this.sparkSources.needsUpdate = this.sparkDirections.needsUpdate = this.sparkColors.needsUpdate = this.sparkTimes.needsUpdate = true
    this.sparkMesh.visible = true
  }

  shock(at: Vector3, radius: number, color: Color) {
    let oldest = this.impacts[0]
    for (const wave of this.impacts) if (wave.age > oldest.age) oldest = wave
    oldest.age = 0
    oldest.radius = radius
    oldest.mesh.position.copy(at).y += 0.05
    oldest.mesh.rotation.set(-Math.PI / 2, 0, 0)
    this.style(oldest.mesh, 7, 0, color, radius, radius, this.reduced ? .50 : .90)
  }

  projectile(ranged: boolean) {
    const mesh = this.projectiles.find(item => !item.visible)
    if (!mesh) return null
    mesh.rotation.set(-Math.PI / 2, 0, 0, 'YXZ')
    this.style(mesh, ranged ? 9 : 8, 0, ranged ? arrow : violet,
      ranged ? .24 : 1.12, ranged ? .74 : .70, .89)
    return mesh
  }
  reflect(mesh: Mark) { mesh.material.uniforms.tint.value.copy(paleGold) }
  releaseProjectile(mesh: Mark) { mesh.visible = false }

  tick(dt: number) {
    this.time += dt
    for (const wave of this.impacts) {
      if (wave.age >= 0.42) continue
      wave.age += dt
      wave.mesh.visible = wave.age < 0.42
      wave.mesh.material.uniforms.progress.value = clamp(wave.age / 0.42, 0, 1)
    }
    this.sparkMesh.visible = this.time < this.sparkEnd
    this.sparkMesh.material.uniforms.clock.value = this.time
  }

  present(enemies: readonly Enemy[], camera: PerspectiveCamera, locked: Enemy | null, player: Vector3, facing: number, reduced: boolean) {
    this.reduced = reduced
    camera.updateMatrixWorld()
    let floor = 0, finish = 0, warnings = 0
    const forwardX = Math.sin(facing), forwardZ = Math.cos(facing)
    for (const e of enemies) {
      if (e.hp <= 0 || !e.rig.root.visible) continue
      const at = e.rig.root.position
      const distance = player.distanceToSquared(at)
      if (floor < this.postures.length && distance <= 13 ** 2 && (e.posture > 0 || e === locked)) {
        const mesh = this.postures[floor++]
        mesh.position.copy(at).y += 0.058
        mesh.rotation.set(-Math.PI / 2, 0, 0)
        const radius = e.spec.r + (e.canFinish ? .58 : .40)
        this.style(mesh, 3, 0, e.canFinish ? ember : paleGold, radius, radius, 0.77, e.posture)
      }
      if (e.canFinish && e !== locked && distance < 10 ** 2 && finish < this.finishers.length) {
        const marker = this.finishers[finish++]
        e.rig.nodes.Chest.getWorldPosition(marker.position).y += 0.14
        const size = .185 + (reduced ? 0 : .021 * Math.sin(this.time * 7))
        this.style(marker, 5, 1, ember, size, size, .92, Number(reduced))
      }
      const mark = this.marker(e.id)
      if (mark) {
        mark.material.uniforms.clock.value = this.time
        if (!e.beat.danger) {
          mark.position.copy(e.rig.tip)
          mark.material.uniforms.axis.value.subVectors(e.rig.tip, e.rig.base)
        }
      }
      if (warnings < this.edges.length && distance < 23 ** 2 && Number.isFinite(e.secondsToImpact) && !e.landed) {
        const rear = (at.x - player.x) * forwardX + (at.z - player.z) * forwardZ < -.9
        if (this.edge(this.edges[warnings], e.rig.tip, camera, e.beat.danger, e.cueShown, e.secondsToImpact, rear)) warnings++
      }
    }
    for (const cue of this.cues) {
      if (cue.owner >= 0 || !cue.mesh.visible || warnings === this.edges.length) continue
      if (this.edge(this.edges[warnings], cue.mesh.position, camera, false, cue.white, 0.24)) warnings++
    }
    for (; finish < this.finishers.length; finish++) this.finishers[finish].visible = false
    for (; floor < this.postures.length; floor++) this.postures[floor].visible = false
    for (; warnings < this.edges.length; warnings++) this.edges[warnings].visible = false

    this.lock.visible = !!locked?.hp
    if (locked && locked.hp > 0) {
      locked.rig.nodes.Chest.getWorldPosition(this.anchor)
      this.lock.position.copy(this.anchor).y += 0.18
      if (player.distanceToSquared(this.lock.position) < .83) this.lock.visible = false
      else {
        const broken = locked.canFinish
        const size = broken ? .23 + (reduced ? 0 : .02 * Math.sin(this.time * 7)) : .164
        this.style(this.lock, broken ? 5 : 4, 1, broken ? ember : paleGold, size, size, 0.96, Number(reduced))
      }
    }
  }

  private edge(mesh: Mark, at: Vector3, camera: PerspectiveCamera, danger: boolean, white: boolean, remaining: number, rear = false) {
    this.view.copy(at).applyMatrix4(camera.matrixWorldInverse)
    this.screen.copy(at).project(camera)
    const onscreen = this.view.z < -camera.near && Math.abs(this.screen.x) < .97 && Math.abs(this.screen.y) < .97
    if (onscreen && !rear) return false
    const x = this.view.x
    const y = (onscreen && rear) || (Math.abs(x) < 0.06 && this.view.z > 0) ? -1 : this.view.y * 0.72
    const scale = 1 / Math.max(0.01, Math.abs(x), Math.abs(y))
    mesh.material.uniforms.center.value.set(x * scale * 0.915, y * scale * 0.89)
    const n = Math.hypot(x, y) || 1
    mesh.material.uniforms.axis.value.set(-y / n, x / n, 0)
    this.style(mesh, 6, 2, danger ? crimson : white ? pearl : warm,
      .108 / Math.sqrt(camera.aspect), .064, danger || white ? .94 : .55 + .36 * (1 - clamp(remaining / 0.76, 0, 1)))
    return true
  }

  get edgeVisible() { return this.edges.some(mesh => mesh.visible) }

  hideTactical() {
    this.lock.visible = false
    for (const mesh of this.edges) mesh.visible = false
    for (const mesh of this.postures) mesh.visible = false
    for (const mesh of this.finishers) mesh.visible = false
  }

  reset() {
    for (const cue of this.cues) {
      cue.owner = 0
      cue.mesh.visible = false
    }
    for (const wave of this.impacts) {
      wave.age = 1
      wave.mesh.visible = false
    }
    this.hideTactical()
    for (const mesh of this.projectiles) mesh.visible = false
    this.lock.visible = this.sparkMesh.visible = false
    this.sparkTimes.array.fill(0)
    this.sparkTimes.needsUpdate = true
    this.sparkEnd = this.time
  }
}
