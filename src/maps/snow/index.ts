import * as T from 'three'
import { ordinaryMotion } from '../types'
import { affects, Fires, Hangings, type Slash } from '../shared/interactive'
import { skyline } from '../shared/light'
import { outdoor, type OutdoorContext, type OutdoorDetail } from '../shared/outdoor'
import { quatY } from '../shared/props'
import { fractal, random, smooth } from '../shared/terrain'
import { Tracks } from '../shared/tracks'
import { snowStructures } from './architecture'
import { climb, height, paint, valley, waypoints } from './terrain'

export function createMap() {
  const tracks = new Tracks(105)
  return outdoor({
    id: 'snow', title: '苍雪古脊', subtitle: '冻松坡 · 冰裂峡谷 · 山顶祭坛', size: 320,
    tiles: 8, subdivisions: 27, height, paint, waypoints,
    ground: { surface: 'snow', tile: 4.3, stone: 'basalt', sparkle: 'snow', tracks },
    look: {
      sun: [.77, .32, .51], sunlight: '#ffdfae', power: 3.80, shadow: '#91b0eb', bounce: '#8ba7c8',
      sky: '#718fb8', horizon: '#dbced0', haze: '#a9bdd6', density: .0044, exposure: 1.07,
    },
    decorate: (ctx) => decorate(ctx, tracks),
  })
}
function decorate(ctx: OutdoorContext, tracks: Tracks): OutdoorDetail {
  const { root, height, materials, props, particles } = ctx
  const rng = random(94104), cloth = new Hangings(root), fires = new Fires(root, particles, 82)
  const scene = snowStructures(ctx, fires, cloth)
  const bark = materials.surface('bark', { color: '#8b9bad' })
  const leaves = materials.surface('soil', { color: '#507a77', flatShading: true })
  const snow = materials.surface('snow', { color: '#e3f1ff', flatShading: true })
  const blue = materials.surface('ice', { color: '#83abc5', flatShading: true })
  const stone = materials.surface('basalt', { flatShading: true })
  const axis = new T.Vector2(.96, .29).normalize()
  const shelters: { x: number; y: number; z: number; width: number; h: number }[] = []
  const pines: { p: T.Vector3; h: number; last: number }[] = []
  skyline(root, materials, 'snow', 162, 1.5, ['#8d9db5', '#a5b0c4', '#b9c1d0'], 79, 13)

  function mass(x: number, z: number, size: number, h: number, angle: number, safe = false) {
    const y = height(x, z), q = quatY(angle).multiply(new T.Quaternion().setFromEuler(new T.Euler(.14, 0, -.23)))
    props.add(props.stone, stone, x, y + h * .27, z, size, h, size * .69, q, 215)
    props.add(props.stone, snow, x + size * .10, y + h * .59, z + size * .05, size * .83, h * .33, size * .68, q, 215)
    if (size >= 3 || safe) props.solid(props.stone, x, y + h * .27, z, size, h, size * .69, q)
    if (safe) shelters.push({ x, y, z, width: size * .40, h })
  }
  function pine(x: number, z: number, h: number, interactive: boolean) {
    const y = height(x, z), path = rng() * 6.283, r = h * .112, lean = -h * .18
    const base = new T.Vector3(x, y - .27, z), center = new T.Vector3(x + lean * .51, y + h * .42, z + h * .11)
    const tip = new T.Vector3(x + lean, y + h * .85, z + h * .16)
    props.beam(base, center, r, r, bark, 135, props.trunk)
    props.beam(center, tip, r * .69, r * .76, bark, 136, props.trunk)
    if (interactive) {
      props.cylinder(x - .1, y + h * .28, z, r * .53, h * .31)
      pines.push({ p: new T.Vector3(x, y, z), h, last: -9 })
    }
    for (let b = 0; b < 5; b++) {
      const a = path + b * 2.44, s = (1 - b * .111) * h * .43
      const pa = base.clone().lerp(tip, .27 + b * .158)
      const pb = pa.clone().add(new T.Vector3(Math.cos(a) * s * .83 - .29, s * .20, Math.sin(a) * s))
      const yaw = Math.atan2(pb.x - pa.x, pb.z - pa.z)
      props.beam(pa, pb, r * .45, r * .46, bark, 125, props.trunk)
      props.add(props.stone, leaves, pb.x, pb.y + .20, pb.z, s * 1.01, s * .41, s * 1.87, yaw, 142)
      props.add(props.stone, snow, pb.x - .11, pb.y + s * .18, pb.z, s * 1.0, s * .30, s * 1.80, yaw, 142)
    }
    props.add(props.cone, snow, tip.x, tip.y -.10, tip.z, h * .27, h * .28, h * .22, path, 149)
  }
  pine(12.8, 130, 9.3, true)
  pine(18.3, 119.9, 10.8, true)
  pine(-12.1, 79.2, 10, true)
  pine(37.6, 35.7, 8.7, true)
  for (let i = 0; i < 247; i++) {
    const x = (rng() - .5) * 310, z = -43 + rng() * 190
    const d = Math.min(climb.at(x, z, 12).d, valley.at(x, z, 12).d)
    if (d < 2.7 || (d > 11 && fractal(x * .045, z * .039) < .42)) continue
    pine(x, z, 3.95 + rng() * 8.0, d < 9)
  }
  for (let i = 0; i < 142; i++) {
    const x = (rng() - .5) * 302, z = (rng() - .5) * 305
    const d = Math.min(climb.at(x, z, 18).d, valley.at(x, z, 18).d)
    if (d < 4.2 || (z < -127 && Math.abs(x - 18) < 18.6)) continue
    const scale = 2.5 + rng() ** 2.4 * 13.5
    mass(x, z, scale, scale * (1.39 + rng() * 1.26), .39 + rng() * 1.61)
  }
  for (const [x, z, s, h] of [[-65, 27, 14, 25], [-64, 11, 16, 28], [-61, -5, 12, 23],
    [58, 23, 18, 26], [48, -4, 12, 20], [32, -26, 9, 17], [9, -58, 14, 28], [-41, -53, 11, 23],
    [-24, -81, 8, 8.7], [-18.9, -86, 7.0, 7.9], [-22, -95, 5, 9.1], [-30, -104, 7.0, 11.1],
    [-15, -106, 7, 8.9], [-6.7, -114, 6.7, 9.2], [7, -125, 9, 13], [27, -126, 8, 9.7]]) {
    mass(x, z, s, h, .86, z < -77)
  }
  for (let i = 0; i < 41; i++) {
    const t = i / 40, p = valley.curve.getPointAt(t), d = valley.curve.getTangentAt(t)
    const off = (4.6 + rng() * 3.8) * (i % 2 ? -1 : 1), x = p.x + d.z * off, z = p.z - d.x * off
    const y = height(x, z), s = 1.8 + rng() * 3.2
    props.add(props.stone, blue, x, y + s * .21, z, s * .81, s * 2.4, s * .91, rng() * 4, 134)
  }
  scene.walkways()
  scene.altar()
  for (const [x, z, h] of [[17.9, 129, 3.9], [-15.5, 73, 4.8], [-24, 68, 4.5], [6, 58.5, 4.1], [42.6, 18, 4.0],
    [19, -33, 3.7], [-13.9, -47, 3.65], [-31, -56, 2.5], [-8.0, -71, 3.7], [-14.9, -85.6, 4.0],
    [-25.6, -102.6, 3.6], [-3.9, -118, 4.4]]) scene.banner(x, z, h, .34)
  scene.brazier(16.7, 130.6)
  scene.brazier(42.1, 13.4, true)
  scene.brazier(-14.4, -85.35)
  scene.brazier(-14.5, -101.1)
  let powderIn = 0, stepIn = 0, time = 0, count = 0, last = -10, name = '', motion = ordinaryMotion
  const tmp = new T.Vector3(), branch = new T.Vector3()
  function shake(pine: typeof pines[number], strength: number) {
    if (time - pine.last < 2.7) return false
    pine.last = time
    tmp.copy(pine.p).add(new T.Vector3(-.52, pine.h * .45, .24))
    const lift = Math.sqrt(strength)
    particles.spray('dust', tmp, 30, '#c1d9ee', pine.h * .18, 1.28 * lift, 3.1, .85, .41, .26, -1.27)
    particles.spray('snow', tmp, 45, '#eef8ff', pine.h * .21, .65 * lift, 2.55, .127, .3, .24, -1.36)
    ctx.play('snow')
    count++
    name = '古松抖落积雪'; last = time
    return true
  }
  return {
    movement(input) {
      const { pos: p, time: t, grounded } = input
      const high = smooth(58.3, 66, p.y) * (1 - smooth(91, 97, p.y)) * smooth(-72, -83.5, p.z)
      const cycle = (t + 2.1) % 13.8, gust = high * smooth(1.65, 3.8, cycle) * smooth(10.9, 7.0, cycle)
      const sheltered = high > .055 && shelters.some((s) => {
        const dx = p.x - s.x, dz = p.z - s.z
        const along = dx * axis.x + dz * axis.y, offset = Math.abs(dx * axis.y - dz * axis.x)
        return Math.abs(p.y - s.y) < s.h * .67 && along > .8 && along < s.width * 2.85 + 2 &&
          offset < s.width * (.64 + .075 * along)
      })
      const force = gust * (sheltered ? .08 : 1)
      const deep = grounded && p.y - height(p.x, p.z) < .35 ? .18 : 0
      return { ...ordinaryMotion, speed: 1 - deep * .43 - force * .25, traction: 1 - force * .22, wind: gust,
        sheltered, pushX: axis.x * force * 9.0, pushZ: axis.y * force * 9.0, sink: deep * .43 }
    },
    update(dt, t, p, v, cam, frame) {
      time = t
      const fly = frame.mode === 'fly'
      motion = frame.motion
      fires.update(dt, t, cam.position)
      cloth.update(dt, t, p, cam.position, .38 + 1.38 * motion.wind)
      if (fly) tracks.time.value = t
      if (!fly) {
        const ground = height(p.x, p.z)
        tracks.move(t, p, v, frame.grounded && Math.abs(p.y - ground) < .40, false, true)
        if (fires.ignite(p, t)) { ctx.play('fire'); name = '避风火盆已点亮'; last = time }
        if (Math.hypot(v.x, v.z) > 2.2) {
          for (const pine of pines) {
            if (Math.abs(pine.p.y - p.y) < 1.3 && Math.hypot(pine.p.x - p.x, pine.p.z - p.z) < 1.27) shake(pine, 1)
          }
        }
        stepIn -= dt
        if (stepIn <= 0 && frame.grounded && Math.abs(p.y - ground) < .35 && Math.hypot(v.x, v.z) > 2) {
          particles.spray('snow', p, 5, '#d3edff', .31, .52, .74, .18, -.7 * v.x, -.7 * v.z, .35)
          ctx.play('snow')
          stepIn = .4
        }
      }
      powderIn -= dt
      if (powderIn <= 0) {
        const gust = fly ? .39 : motion.wind, ref = fly ? cam.position : p
        const force = gust * (motion.sheltered ? .28 : 1)
        tmp.copy(ref).add(new T.Vector3(-3.5 - force * 7, .2 + rng() * 5, (rng() - .5) * 11))
        particles.spray('snow', tmp, fires.warmth(ref) ? 3 : 7 + Math.round(force * 35), '#cee8fa', 5.7 + force * 5,
          .43, 2.8, .13 + force * .19, 1.13 + axis.x * gust * 15, .34 + axis.y * gust * 13, -.87 - gust * 2.2)
        if (force > .40 && !fires.warmth(ref)) {
          tmp.y = ref.y + 1.15
          particles.spray('dust', tmp, 7, '#bddef6', 4.8, .43, 2.2, 1.9, axis.x * gust * 12, axis.y * gust * 12, .22)
        }
        powderIn = .16 - force * .096
      }
    },
    slash(slash: Slash) {
      if (fires.ignite(slash.origin, time, slash)) { ctx.play('fire'); name = '刀风点亮火盆'; last = time }
      const n = cloth.disturb(slash)
      count += n
      for (const pine of pines) {
        branch.copy(pine.p); branch.y += Math.min(2.8, pine.h * .29)
        if (affects(slash, branch, 5.2)) shake(pine, 2)
      }
    },
    activity() {
      return { name: motion.sheltered && motion.wind > .17 ? '背风掩体' : motion.wind > .28 ? '高脊阵风 · 寻找掩体' :
        time - last < 3.2 ? name : '自由探索',
      surface: '风蚀雪壳', lit: fires.count, disturbed: count, prints: tracks.count, splashes: 0 }
    },
  }
}

