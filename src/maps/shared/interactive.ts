import * as T from 'three'
import { meshAt } from './props'
import { clamp, smooth } from './terrain'
import type { Particles } from './particles'

export interface Slash {
  origin: T.Vector3
  forward: T.Vector3
}
export function affects(slash: Slash, p: T.Vector3, reach = 3.5) {
  const dx = p.x - slash.origin.x, dz = p.z - slash.origin.z
  const d = Math.hypot(dx, dz)
  return d <= reach && Math.abs(p.y - slash.origin.y - .7) <= 2.5 &&
    (d < .5 || dx * slash.forward.x + dz * slash.forward.z > d * -.21)
}

interface Wick { p: T.Vector3; flame: T.Mesh; started: number; seed: number }
export class Fires {
  private readonly light: T.SpotLight[] = []
  private readonly fires: Wick[] = []
  private readonly sorted: Wick[] = []
  private readonly flame = new T.PlaneGeometry(.51, .64, 1, 8)
  private readonly glow = new T.ShaderMaterial({
    transparent: true, depthWrite: false, side: T.DoubleSide,
    uniforms: { uClock: { value: 0 } },
    vertexShader: `
      uniform float uClock;
      varying vec2 tex;
      void main() {
        tex = uv;
        vec3 p = position;
        float seed = modelMatrix[3].x * .8 + modelMatrix[3].z * .4;
        p.x += sin(uClock * 12. + seed + tex.y * 5.) * pow(tex.y, 1.4) * .092;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
      }
    `,
    fragmentShader: `
      uniform float uClock;
      varying vec2 tex;
      void main() {
        float taper = (1. - tex.y) * .39;
        float flame = 1. - smoothstep(taper*.55,taper+.035,abs(tex.x-.5));
        flame *= smoothstep(0.,.24,tex.y) * (1. - smoothstep(.68,.985,tex.y));
        float wisp = .79 + .11 * sin(uClock * 14. + tex.y * 9.);
        vec3 color = mix(vec3(3.5,.24,.025),vec3(4.1,2.2,.75),flame * (1. - tex.y * .48));
        float halo = exp(-length((tex - vec2(.5,.33))*vec2(2.5, 1.4))*6.) * .42;
        gl_FragColor = vec4(color, (flame + halo) * wisp);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  private emberIn = 0
  constructor(root: T.Group, private readonly particles: Particles, readonly power: number) {
    for (let i = 0; i < 2; i++) {
      const spot = new T.SpotLight('#ff9d50', 0, 13, 1.04, .66, 2)
      spot.castShadow = i === 0
      spot.shadow.mapSize.set(256, 256)
      spot.shadow.camera.near = .16
      spot.shadow.normalBias = .065
      spot.shadow.bias = -.0004
      root.add(spot, spot.target)
      this.light.push(spot)
    }
  }
  add(root: T.Group, x: number, y: number, z: number, initial = false) {
    const flame = meshAt(root, this.flame, this.glow, x, y + .13, z)
    flame.castShadow = false
    flame.visible = initial
    this.fires.push({ p: new T.Vector3(x, y, z), flame, started: initial ? 0 : Infinity, seed: x - z })
  }
  ignite(p: T.Vector3, now: number, slash?: Slash) {
    let lit = 0
    for (const fire of this.fires) {
      if (fire.started !== Infinity) continue
      if (slash ? affects(slash, fire.p, 4.5) :
        Math.hypot(fire.p.x - p.x, fire.p.z - p.z) < 2.28 && Math.abs(fire.p.y - p.y) < 2.8) {
        fire.started = now
        fire.flame.visible = true
        this.particles.spray('ember', fire.p, 18, '#ffc066', .14, 1, .72, .075)
        lit++
      }
    }
    return lit
  }
  update(dt: number, time: number, camera: T.Vector3) {
    this.emberIn -= dt
    this.glow.uniforms.uClock.value = time
    this.sorted.length = 0
    for (const fire of this.fires) {
      if (fire.started === Infinity) continue
      const d = fire.p.distanceToSquared(camera)
      fire.flame.visible = d < 75 ** 2
      if (!fire.flame.visible) continue
      const swell = smooth(0, .6, time - fire.started)
      fire.flame.scale.set(.72, (.85 + Math.sin(time * 12.1 + fire.seed) * .16) * swell, .72)
      fire.flame.rotation.z = Math.sin(time * 8.15 + fire.seed) * .12
      fire.flame.rotation.y = Math.atan2(camera.x - fire.p.x, camera.z - fire.p.z)
      if (d < 25 ** 2) {
        this.sorted.push(fire)
        if (this.emberIn <= 0) {
          this.particles.spray('ember', fire.p, 2, '#ffae48', .17, .50, 1.35, .058, .32, .13, .52)
        }
      }
    }
    if (this.emberIn <= 0) this.emberIn = .21
    this.sorted.sort((a, b) => a.p.distanceToSquared(camera) - b.p.distanceToSquared(camera))
    for (let i = 0; i < this.light.length; i++) {
      const spot = this.light[i], fire = this.sorted[i]
      spot.intensity = fire ? this.power * smooth(0, .55, time - fire.started) *
        (1 + .095 * Math.sin(time * 16.2 + fire.seed) + .038 * Math.cos(time * 31.1)) : 0
      if (fire) {
        spot.position.copy(fire.p).add(new T.Vector3(0, -.08, .19))
        spot.target.position.copy(fire.p).add(new T.Vector3(.28, -1.4, 1.8))
      }
    }
  }
  warmth(p: T.Vector3) {
    return this.fires.some(f => f.started !== Infinity && f.p.distanceToSquared(p) < 15.4)
  }
  get count() { return this.fires.filter(f => f.started !== Infinity).length }
}

interface Hanging {
  mesh: T.Mesh<T.PlaneGeometry, T.Material>
  anchor: T.Vector3
  width: number
  length: number
  phase: number
  swing: number
  speed: number
  yaw: number
}
export class Hangings {
  private readonly items: Hanging[] = []
  constructor(private root: T.Group) {}
  add(material: T.Material, p: T.Vector3, width: number, length: number, yaw: number, patterned = false) {
    const geometry = new T.PlaneGeometry(width, length, 5, 14)
    const positions = geometry.attributes.position
    const colors: number[] = []
    for (let i = 0; i < positions.count; i++) {
      const u = (i % 6) / 5, v = Math.floor(i / 6) / 14
      const stripe = patterned && (u === 0 || u === 1 || Math.round(v * 14) % 8 === 2)
      const pigment = stripe ? new T.Color('#f0bb75') : new T.Color('#fcf2e2')
      colors.push(pigment.r, pigment.g, pigment.b)
    }
    geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
    geometry.boundingSphere = new T.Sphere(new T.Vector3(0, -length * .45, 0), length * 1.2)
    const mesh = new T.Mesh(geometry, material)
    mesh.position.copy(p)
    mesh.rotation.y = yaw
    mesh.castShadow = mesh.receiveShadow = true
    this.root.add(mesh)
    const item = { mesh, anchor: p.clone(), width, length, phase: p.x * .51 + p.z * .21, swing: 0, speed: 0, yaw }
    this.items.push(item)
    this.reshape(item, 0, .15)
    return item
  }
  disturb(slash: Slash) {
    let hit = 0
    for (const item of this.items) {
      const middle = item.anchor.clone().add(new T.Vector3(0, -item.length * .6, 0))
      if (!affects(slash, middle, 4.4)) continue
      item.speed += 4.3 + item.length * .19
      hit++
    }
    return hit
  }
  update(dt: number, t: number, p: T.Vector3, camera: T.Vector3, wind: number) {
    let contact = false
    for (const item of this.items) {
      const d = item.anchor.distanceToSquared(camera)
      item.mesh.visible = d < 150 ** 2
      item.mesh.castShadow = d < 56 ** 2
      if (d >= 106 ** 2) continue
      const near = Math.hypot(p.x - item.anchor.x, p.z - item.anchor.z) < item.width * .55 + .52 &&
        p.y + 1.2 > item.anchor.y - item.length && p.y < item.anchor.y
      if (near) {
        item.speed += dt * 22
        contact = true
      }
      item.speed += (-item.swing * 12 - item.speed * 2.6) * dt
      item.swing = clamp(item.swing + item.speed * dt, -.85, 1.35)
      this.reshape(item, t, wind)
    }
    return contact
  }
  private reshape(item: Hanging, time: number, wind: number) {
    const { mesh, width, length, phase, swing } = item, pos = mesh.geometry.attributes.position
    mesh.rotation.y = item.yaw + swing * .33
    for (let i = 0; i < pos.count; i++) {
      const u = (i % 6) / 5 - .5, v = Math.floor(i / 6) / 14
      const wave = Math.sin(time * (3.2 + wind * 2) + phase + v * 9 + u * 3)
      const lift = clamp(wind * .22 + swing * .21 + wave * .10, -.27, .58)
      const torn = v ** 9 * (.045 * Math.sin(u * 31) + .10 * Math.abs(u))
      pos.setXYZ(i, u * width * (1 - .10 * v) + wind * length * v * v * .24,
        -length * (v * (1 - lift * .35) - torn),
        v * (swing + wind * .37) * length * .35 + wave * v * length * (.08 + wind * .04))
    }
    pos.needsUpdate = true
    mesh.geometry.computeVertexNormals()
  }
}

export class Spring {
  angle = 0
  velocity = 0
  step(dt: number) {
    this.velocity += (-this.angle * 22 - this.velocity * 3.7) * dt
    this.angle += this.velocity * dt
    return this.angle
  }
  kick(force: number) { this.velocity = clamp(this.velocity + force, -10, 10) }
}

