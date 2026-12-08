import * as T from 'three'
import { height } from './terrain'
import { daylight } from '../render/daylight'
import { meadowHabitats } from '../game/field'
import { faunaGeometry, type FaunaKind } from './fauna-models'

export type FaunaPulse = 'repulse' | 'release' | 'aftershock'
const rate = 1 / 24
const flockSize = 5, clusterSize = 6
const far = Number.POSITIVE_INFINITY
const lerp = T.MathUtils.lerp, clamp = T.MathUtils.clamp
const smooth = (n: number) => { const t = clamp(n, 0, 1); return t * t * (3 - 2 * t) }
const spread = (i: number) => {
  const r = Math.sin(i * 73.029 + 7.18) * 4237.16
  return (r - Math.floor(r)) * 2 - 1
}

const poseAngle = `
  float activity=faunaState.y;
  float phase=faunaClock+faunaState.x;
  float angle=0.;
  if (faunaKind < .5) {
    if (faunaPart.x > .5 && faunaPart.x < 1.5) {
      float spreadWing=mix(-1.30,.03,activity);
      angle=sign(position.x)*(spreadWing+sin(phase*21.+2.7*abs(position.x))*mix(.05,1.13,activity));
    } else if (faunaPart.x > 2.5) {
      angle=.24*activity*step(3.5,faunaPart.x)+.14*(1.-activity)*sin(phase*5.);
    }
  } else if (faunaKind < 1.5) {
    angle=faunaPart.y*(.40+1.05*sin(phase*(17.+5.*faunaState.z)));
  } else if (faunaPart.x > 1.5 && faunaPart.x < 3.5) {
    angle=-1.03*(1.-activity)+.053*sin(phase*3.4);
  } else if (faunaPart.x > 3.5) {
    angle=faunaPart.y*.46*max(0.,activity-.52)*2.*sin(phase*14.);
  }
  angle *= faunaPart.z;
  float cs=cos(angle), sn=sin(angle);
`
const faunaPose = `
  if (faunaKind < 1.5 && abs(faunaPart.x-1.)<.1) {
    vec2 hinge=vec2(faunaPart.y*mix(.115,.026,step(.5,faunaKind)),0.);
    transformed.xy=hinge+mat2(cs,sn,-sn,cs)*(transformed.xy-hinge);
  } else if (faunaKind < .5) {
    if (faunaPart.x > 2.5) {
      vec2 pivot = faunaPart.x > 3.5 ? vec2(-.075,.03) : vec2(.075,.222);
      transformed.yz=pivot+mat2(cs,sn,-sn,cs)*(transformed.yz-pivot);
    }
    transformed.y+=.065*max(0.,sin(phase*3.))*pow(max(0.,sin(phase*.63)),7.)*(1.-activity);
  } else if (faunaKind > 1.5) {
    if (faunaPart.x > 1.5 && faunaPart.x < 3.5) {
      vec2 pivot=vec2(.71,.30);
      transformed.yz=pivot+mat2(cs,-sn,sn,cs)*(transformed.yz-pivot);
    } else if (faunaPart.x > 3.5) {
      vec2 pivot=vec2(.68,faunaPart.x>5.5?-.32:.275);
      transformed.yz=pivot+mat2(cs,sn,-sn,cs)*(transformed.yz-pivot);
    }
  }
  if (faunaKind > 1.5 && abs(faunaPart.x-3.)<.1 && faunaState.w < .5)
    transformed=vec3(0.,.94,.41);
  if (faunaKind > .5 && faunaKind < 1.5) {
    float isLamp=step(4.5,faunaPart.x);
    if (isLamp > .5 && faunaState.z < .5) transformed=vec3(0.);
    if (faunaState.z > .5 && abs(faunaPart.x-1.)<.1) {
      transformed.x *= .14;
      transformed.z *= .46;
    }
    transformed.y+=.14*sin(phase*4.7);
  }
`
function batch(scene: T.Scene, kind: FaunaKind, size: number, clock: { value: number }) {
  const g = faunaGeometry(kind), data = new T.InstancedBufferAttribute(new Float32Array(size * 4), 4)
  data.setUsage(T.DynamicDrawUsage)
  g.setAttribute('faunaState', data)
  const m = new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: .84 })
  m.onBeforeCompile = shader => {
    shader.uniforms.faunaClock = clock
    shader.uniforms.faunaKind = { value: kind === 'birds' ? 0 : kind === 'insects' ? 1 : 2 }
    shader.vertexShader = 'uniform float faunaClock; uniform float faunaKind; attribute vec3 faunaPart; attribute vec4 faunaState; varying float faunaGlow;\n' + shader.vertexShader
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + poseAngle + `
        if (faunaKind < 1.5 && abs(faunaPart.x-1.)<.1) objectNormal.xy=mat2(cs,sn,-sn,cs)*objectNormal.xy;
        else if (faunaKind > 1.5 && faunaPart.x > 1.5 && faunaPart.x < 3.5)
          objectNormal.yz=mat2(cs,-sn,sn,cs)*objectNormal.yz;
        else if (faunaKind < .5 || faunaKind > 1.5) objectNormal.yz=mat2(cs,sn,-sn,cs)*objectNormal.yz;
      `)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nfaunaGlow=faunaState.z*(.54+.46*sin(2.35*phase)*sin(2.35*phase));\n' + faunaPose)
    shader.fragmentShader = 'varying float faunaGlow;\n' + shader.fragmentShader
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.38,.85,.30)*faunaGlow;')
      .replace('#include <opaque_fragment>', `
        float rimSoft = pow(1.-abs(dot(normal,normalize(vViewPosition))),2.);
        outgoingLight += vec3(.30,.23,.16)*rimSoft*(.10+.24*max(0.,normal.y));
        #include <opaque_fragment>`)
  }
  m.customProgramCacheKey = () => 'meadow-fauna-silhouette'
  daylight(m)
  const mesh = new T.InstancedMesh(g, m, size)
  mesh.name = 'Fauna ' + kind
  mesh.frustumCulled = false
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  scene.add(mesh)
  return { mesh, data }
}

type Roost = { x: number; z: number; y: number }
type Animal = {
  home: Roost
  cover: Roost
  from: Roost
  to: Roost
  age: number
  duration: number
  alarm: number
  quiet: number
  turn: number
  heading: number
  scale: number
}
function habitat(x: number, z: number, coverX: number, coverZ: number, scale: number): Animal {
  const home = { x, z, y: height(x, z) }, cover = { x: coverX, z: coverZ, y: height(coverX, coverZ) }
  return { home, cover, from: home, to: home, age: far, duration: 1, alarm: far, quiet: 0, turn: 1, heading: .25, scale }
}
const range = (x: number, z: number, at: Roost) => Math.hypot(x - at.x, z - at.z)

export class Fauna {
  private clock = { value: 0 }
  private pose = new T.Object3D()
  private lastPlayer = new T.Vector3()
  private accumulated = rate
  private stepStartX = 0
  private stepStartZ = 0
  private waking = false
  private wind = 0
  private flock = meadowHabitats.flocks.map(([x, z, u, v]) => habitat(x, z, u, v, .31))
  private deer = meadowHabitats.deer.map(([x, z, u, v, scale]) => habitat(x, z, u, v, scale))
  private bloom = meadowHabitats.blooms.map(([x, z, shade]) => ({
    x, z, shade, ground: height(x, z), vx: 0, vz: 0, ox: 0, oz: 0, lift: 0,
  }))
  private birds
  private insects
  private animals

  constructor(scene: T.Scene) {
    this.birds = batch(scene, 'birds', this.flock.length * flockSize, this.clock)
    this.insects = batch(scene, 'insects', this.bloom.length * clusterSize, this.clock)
    this.animals = batch(scene, 'deer', this.deer.length, this.clock)
  }

  pulse(kind: FaunaPulse, origin: Readonly<T.Vector3>, facing: number) {
    const reach = kind === 'release' ? 27 : kind === 'aftershock' ? 18 : 16
    const fx = Math.sin(facing), fz = Math.cos(facing)
    const send = (animal: Animal, limit: number) => {
      if (Number.isFinite(animal.age)) return
      const dx = animal.to.x - origin.x, dz = animal.to.z - origin.z, distance = Math.hypot(dx,dz)
      if (distance > limit || Math.abs(animal.to.y - origin.y) > 7.5) return
      if (kind === 'release' && distance > 4 && dx * fx + dz * fz < distance * .48) return
      animal.alarm = Math.min(animal.alarm, distance / (kind === 'release' ? 31 : 23))
      animal.turn = dx * fz - dz * fx < 0 ? -1 : 1
    }
    for (const bird of this.flock) send(bird, reach)
    for (const deer of this.deer) send(deer, reach * .73)
  }

  private markWake(player: Readonly<T.Vector3>, active: boolean) {
    const dx = player.x - this.lastPlayer.x, dz = player.z - this.lastPlayer.z
    const distance = Math.hypot(dx, dz)
    if (active && distance < 9) {
      if (!this.waking) { this.stepStartX = this.lastPlayer.x; this.stepStartZ = this.lastPlayer.z }
      this.waking = true
    } else if (distance >= 9) this.waking = false
    this.lastPlayer.copy(player)
  }

  private scatter(player: Readonly<T.Vector3>) {
    const dx = player.x - this.stepStartX, dz = player.z - this.stepStartZ
    const stride = Math.hypot(dx, dz)
    if (stride < .04 || stride >= 9) return
    for (const b of this.bloom) {
      if (Math.abs(player.y - b.ground) > 2.1) continue
      const along = clamp(((b.x - this.stepStartX) * dx + (b.z - this.stepStartZ) * dz) / (stride * stride), 0, 1)
      const ox = b.x - this.stepStartX - along * dx, oz = b.z - this.stepStartZ - along * dz
      const distance = Math.hypot(ox, oz)
      if (distance > 2.75) continue
      const force = (1 - distance / 3.3) * Math.min(1.8, stride * 2.9)
      b.vx = clamp(b.vx + (dx / stride + ox * .43) * force, -2.9, 2.9)
      b.vz = clamp(b.vz + (dz / stride + oz * .43) * force, -2.9, 2.9)
      b.lift = Math.min(1.1, b.lift + .65 * force)
    }
  }

  private move(animal: Animal, dt: number, player: Readonly<T.Vector3>, active: boolean, bird: boolean) {
    if (Number.isFinite(animal.age)) {
      animal.age += dt
      if (animal.age > animal.duration + (bird ? .36 : .15)) {
        animal.age = far
        animal.from = animal.to
        animal.quiet = bird ? 4.4 : 7
      }
      return
    }
    animal.alarm -= dt
    animal.quiet = Math.max(0, animal.quiet - dt)
    if (!active) return
    const distance = range(player.x, player.z, animal.to)
    if (animal.alarm <= 0 || (animal.quiet === 0 && distance < (bird ? 7.2 : 10.1))) {
      animal.from = animal.to
      animal.to = animal.to === animal.home ? animal.cover : animal.home
      animal.duration = bird ? 2.65 : 2.55
      animal.heading = Math.atan2(animal.to.x - animal.from.x, animal.to.z - animal.from.z)
      animal.alarm = far
      animal.age = 0
    } else if (animal.to !== animal.home && animal.quiet === 0 && distance > 14 && range(player.x, player.z, animal.home) > 14) {
      animal.from = animal.to
      animal.to = animal.home
      animal.heading = Math.atan2(animal.to.x - animal.from.x, animal.to.z - animal.from.z)
      animal.duration = bird ? 3.35 : 3.7
      animal.age = 0
    }
  }

  private place(target: ReturnType<typeof batch>, index: number, x: number, y: number, z: number, yaw: number, scale: number, energy: number, glow = 0, horns = 0) {
    this.pose.position.set(x,y,z)
    this.pose.rotation.y = yaw
    this.pose.scale.setScalar(scale)
    this.pose.updateMatrix()
    target.mesh.setMatrixAt(index,this.pose.matrix)
    target.data.setXYZW(index,index * 1.23,energy,glow,horns)
  }

  update(dt: number, player: Readonly<T.Vector3>, active: boolean, windStep = false, gust = 0) {
    const step = Math.min(.12, dt)
    this.clock.value += step
    this.accumulated += step
    this.markWake(player, active && windStep)
    if (this.accumulated < rate) return
    const remainder = this.accumulated % rate
    const delta = this.accumulated - remainder
    this.accumulated = remainder
    if (this.waking) {
      this.scatter(player)
      this.stepStartX = player.x
      this.stepStartZ = player.z
      this.waking = windStep
    }
    const time = this.clock.value
    const air = .23 + .19 * Math.sin(time * .87 + .8) + .32 * Math.min(1, gust)
    this.wind = lerp(this.wind, air, Math.min(1, delta * 3))
    this.flock.forEach((flock, group) => {
      this.move(flock, delta, player, active, true)
      const flying = Number.isFinite(flock.age)
      for (let j = 0; j < flockSize; j++) {
        const index = group * flockSize + j
        const t = flying ? clamp((flock.age - j * .074) / flock.duration, 0, 1) : 1
        const progress = smooth(t)
        const arc = Math.sin(Math.PI * progress)
        const wing = flying ? smooth(t * 14) * (1 - smooth((t - .83) * 6)) : 0
        const bank = arc * flock.turn * (1.25 + this.wind) + spread(index + 7) * (.53 + .82 * arc)
        const x = lerp(flock.from.x, flock.to.x, progress) + Math.cos(flock.heading) * bank
        const z = lerp(flock.from.z, flock.to.z, progress) - Math.sin(flock.heading) * bank + spread(index + 24) * .65
        const lift = Math.sin(Math.PI * t) ** .86 * (2.9 + .14 * j) + arc * this.wind
        const y = lerp(flock.from.y, flock.to.y, progress) + .09 + lift
        this.place(this.birds,index,x,y,z,flock.heading + (flying ? flock.turn * arc * .32 : spread(index) * 1.2),
          flock.scale * (.90 + .15 * spread(index + 129)),wing)
      }
    })
    this.bloom.forEach((b, group) => {
      b.ox = clamp((b.ox + b.vx * delta) * Math.exp(-delta * .85), -2.4, 2.4)
      b.oz = clamp((b.oz + b.vz * delta) * Math.exp(-delta * .85), -2.4, 2.4)
      const drag = Math.exp(-delta * 2.7)
      b.vx *= drag
      b.vz *= drag
      b.lift *= Math.exp(-delta * 1.16)
      for (let j = 0; j < clusterSize; j++) {
        const index = group * clusterSize + j, angle = time * (.59 + (j % 3) * .14) + index * 2.397
        const x = b.x + Math.cos(angle) * (.82 + .5 * spread(index + 42)) + b.ox + this.wind * .44
        const z = b.z + Math.sin(angle * 1.2) * (.85 + .43 * spread(index + 26)) + b.oz
        const glow = b.shade && j >= 2 ? 1 : 0
        this.place(this.insects,index,x,b.ground+.56+.31*Math.sin(angle*.74)+b.lift*(.64+j*.075),z,
          -angle,glow ? .18 + .05 * spread(index) : .145 + .035 * spread(index),1,glow)
      }
    })
    this.deer.forEach((animal, i) => {
      this.move(animal,delta,player,active,false)
      const fleeing = Number.isFinite(animal.age)
      const run = fleeing ? clamp((animal.age - .30) / (animal.duration - .30), 0, 1) : 1
      const progress = smooth(run)
      const arc = Math.sin(Math.PI * progress) * .83 * animal.turn
      const x = lerp(animal.from.x, animal.to.x, progress) + Math.cos(animal.heading) * arc
      const z = lerp(animal.from.z, animal.to.z, progress) - Math.sin(animal.heading) * arc
      const view = range(player.x, player.z, animal.to)
      const bound = fleeing ? smooth(run * 12) * (1 - smooth((run - .82) * 5.55)) : 0
      const jump = bound * .23 * Math.abs(Math.sin(run * 23))
      this.place(this.animals,i,x,height(x,z)+jump,z,animal.heading,animal.scale,
        fleeing ? .57 + bound * .43 : clamp((14.7-view) * .16,0,.56),0,i%2===0 ? 1 : 0)
    })
    for (const b of [this.birds,this.insects,this.animals]) {
      b.mesh.instanceMatrix.needsUpdate = true
      b.data.needsUpdate = true
    }
  }
}
