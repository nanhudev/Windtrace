import * as T from 'three'
import { ordinaryMotion } from '../types'
import { Hangings, affects } from '../shared/interactive'
import { bankClouds, skyline } from '../shared/light'
import { ashlar, turned } from '../shared/sculpt'
import { outdoor, type OutdoorContext, type OutdoorDetail } from '../shared/outdoor'
import { quatY } from '../shared/props'
import { grade, random, smooth } from '../shared/terrain'
import { Tracks } from '../shared/tracks'
import { height, paint, ridge, ruins, vortex, waypoints } from './terrain'
import { crackedArch, driftBank, flutedStone, mesa } from './geology'

export function createMap() {
  const tracks = new Tracks(32)
  return outdoor({
    id: 'desert', title: '圣沙古道', subtitle: '风蚀沙脊 · 引水遗迹 · 裂谷圣山', size: 272,
    tiles: 8, subdivisions: 22, height, paint, waypoints,
    ground: { surface: 'sand', tile: 4.8, sparkle: 'sand', tracks, vortex },
    look: {
      sun: [-.62, .35, -.76], sunlight: '#ffca77', power: 4.54, shadow: '#c5aac7', bounce: '#784969',
      sky: '#536e91', horizon: '#f4af68', haze: '#ca926d', density: .0052, exposure: 1.03,
    },
    decorate: (ctx) => decorate(ctx, tracks),
  })
}
function decorate(ctx: OutdoorContext, tracks: Tracks): OutdoorDetail {
  const { root, materials, particles, props, height } = ctx
  const cloth = new Hangings(root), rng = random(32274)
  const sandstone = materials.surface('sandstone', { color: '#f2d8b1' })
  const band = materials.surface('sandstone', { color: '#a67d60' })
  const golden = materials.surface('sandstone', { color: '#db9c59' })
  const shaded = materials.surface('sandstone', { color: '#bd8e74' })
  const duneMat = materials.surface('sand', { color: '#eacaab' })
  const slabs=[ashlar(2),ashlar(11),ashlar(20)]
  const clothMat = materials.surface('cloth', { color: '#d4492e', side: T.DoubleSide, vertexColors: true })
  const clothGold = materials.surface('cloth', { color: '#db9248', side: T.DoubleSide, vertexColors: true })
  const clothWood = materials.surface('wood')
  skyline(root, materials, 'sandstone', 140, .66, ['#b78776', '#d5a083', '#e2b290'], 55, 10)
  bankClouds(root,materials,570,[12.9,26.3],'#dba37b')
  const stems = flutedStone(true), complete=flutedStone(false)
  const pedestal=turned([[.515,-.50],[.50,-.32],[.43,-.24],[.43,-.11],[.48,-.06],[.48,.12],[.41,.35],[.39,.50]],10)
  const buttes=[mesa(17),mesa(36),mesa(45)]
  const markers: T.Vector3[] = []
  function column(x: number, z: number, h: number, width: number, lean: number, yaw: number, fractured: boolean) {
    const y = height(x, z), offset = h * .425
    const q = quatY(yaw).multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 0, 1), lean))
    const vec = new T.Vector3(0, offset - .23, 0).applyQuaternion(q).add(new T.Vector3(x, y, z))
    const stem=fractured?stems:complete
    props.add(stem,sandstone,vec.x,vec.y,vec.z,width,h*.99,width,q,200)
    props.solid(stem,vec.x,vec.y,vec.z,width,h*.99,width,q)
    if(width>1.9) props.add(driftBank(height,x,z,width*.75,.61,x|0),duneMat,x,y,z,1,1,1,0,133,false)
    for (const f of [0, .085, .20, .77, .91]) {
      if (fractured && f > .77) continue
      const v = new T.Vector3(0, h * f - .22, 0).applyQuaternion(q).add(new T.Vector3(x, y, z))
      props.add(pedestal, f === 0 ? sandstone : band, v.x, v.y, v.z, width * (1.15 - f * .17), .17 + width * .19, width * 1.12, q, 196)
    }
    if (!fractured) {
      const v = new T.Vector3(0, h * .90, 0).applyQuaternion(q).add(new T.Vector3(x, y, z))
      props.add(slabs[2], shaded, v.x, v.y, v.z, width * 1.30, width * .44, width * 1.3, q, 183)
    }
  }
  function banner(x: number, z: number, h: number, angle: number, gold = false) {
    const y = height(x,z), pole = new T.Vector3(x,y+h,z)
    const crossbar=new T.Vector3(Math.cos(angle),0,-Math.sin(angle))
    props.beam(new T.Vector3(x,y-.10,z),pole,.17,.17,clothWood,125)
    props.beam(pole.clone().addScaledVector(crossbar,-.28),pole.clone().addScaledVector(crossbar,1.92),.089,.105,golden,125)
    props.add(pedestal,golden,x,y+h+.22,z,.27,.52,.27,angle,139)
    cloth.add(gold?clothGold:clothMat,pole.clone().addScaledVector(crossbar,1.05),1.41,h*.77,angle,true)
    markers.push(new T.Vector3(x, y, z))
  }
  column(-34, 86, 8.3, 2.2, .15, .04, false)
  column(-25, 83, 6.4, 1.99, -.21, .38, true)
  banner(-25.7, 89.5, 5.6, .18)
  banner(-17.2, 66, 4.8, .48, true)
  banner(-10.3, 41.5, 5.0, .63)
  banner(-8.7, 1.1, 4.25, .27, true)
  banner(19.2, 29.2, 4.45, -.25)
  banner(30.8, 46.0, 5.25, .3)
  banner(39, 14, 4.75, -.4, true)
  banner(8, -68, 5.4, -.5)
  banner(-1.1, -91, 5.65, .10)
  const arch = crackedArch(7.2,6.9,1.02,2.18)
  const archY = 14, yaw = .68
  const q = quatY(yaw)
  function aqueduct(x: number, z: number, length: number) {
    const vector = new T.Vector3(1, 0, 0).applyQuaternion(q)
    for (let i = 0; i < length; i++) {
      const center = new T.Vector3(x, archY, z).addScaledVector(vector, i * 8.25)
      props.add(arch, sandstone, center.x, center.y, center.z, 1, 1, 1, q, 250)
      for (const lateral of [-4.12, 4.12]) {
        const foot = center.clone().addScaledVector(vector, lateral)
        const bottom = height(foot.x, foot.z) - .55, h = Math.max(1.65, archY + 1.1 - bottom)
        for(const y of [bottom+.25,archY+.22])props.add(slabs[1],band,foot.x,y,foot.z,1.59,.49,2.63,q,192)
        for(let row=0;row<Math.ceil(h/.61);row++)props.add(slabs[row%3],row%5===0?band:sandstone,
          foot.x,bottom+(row+.5)*.61,foot.z,1.14,.62,2.27,q,192)
        if(lateral<0) props.add(driftBank(height,foot.x,foot.z,1.65,.61,i),duneMat,foot.x,height(foot.x,foot.z),foot.z,1,1,1,0,135,false)
        props.box(foot.x, bottom + h * .5, foot.z, .55, h * .5, 1.11, q)
      }
      for (let tile = 0; tile < 11; tile++) {
        if (i === length - 1 && tile > 5) break
        const p = center.clone().addScaledVector(vector, (tile - 5) * .75)
        props.add(slabs[tile%3], tile % 3 === 0 ? band : sandstone, p.x, archY + 7.54, p.z, .76, .43, 2.44, q, 245)
        props.box(p.x, archY + 7.54, p.z, .38, .218, 1.22, q)
      }
    }
  }
  aqueduct(25.3, 33.1, 4)
  aqueduct(35, 2, 3)
  for (let i = 0; i <= 34; i++) {
    const t = i / 34, x = 58.0 - t * 15.17, z = 45.0 - t * 25.98
    const y = Math.max(height(x, z) + .025, 13.58 + 8.19 * t)
    const step=slabs[i%3]
    props.add(step,i%4?sandstone:band,x,y-.29,z,2.72,.59,1.19,.528,154)
    const exposed=y-height(x,z)
    if(exposed>.52){
      const courses=Math.min(12,Math.ceil(exposed/.55))
      for(let j=1;j<=courses;j++)props.add(slabs[(i+j)%3],sandstone,x+(j%2)*.11,y-.27-j*.56,z,2.8+j*.095,.61,1.21,.528,136)
    }
    if(i%10===0)props.add(driftBank(height,x-.98,z,2.02,.61,i),duneMat,x-.98,height(x-.98,z),z,1,1,1,0,130,false)
    props.box(x, y - .29, z, 1.36, .295, .595, .528)
  }
  const fallenY = height(-5.8, 10.6) + .26
  const fallen = new T.Quaternion().setFromEuler(new T.Euler(.12, -.22, 1.47))
  props.add(stems, band, -5.8, fallenY, 10.6, .74, 4.45, .74, fallen, 130)
  props.solid(stems, -5.8, fallenY, 10.6, .74, 4.45, .74, fallen)
  for (let i = 0; i < 62; i++) {
    const path = i % 3 ? ruins.curve : ridge.curve, p = path.getPointAt(rng())
    const x = p.x + (rng() - .5) * 58, z = p.z + (rng() - .5) * 66
    const d = Math.min(ruins.at(x, z, 13).d, ridge.at(x, z, 13).d)
    if (d < 4.4 || Math.hypot(x - 22, z - 22) < 15) continue
    column(x, z, 1.1 + rng() ** 1.5 * 10.1, 1.8 + rng() * 2.8, (rng() - .5) * 2, rng() * 6.28, rng() > .22)
  }
  for (let i = 0; i < 126; i++) {
    const x = (rng() - .5) * 202, z = (rng() - .5) * 219
    const d = Math.min(ruins.at(x, z, 14).d, ridge.at(x, z, 14).d)
    if (d < 4.5 || Math.hypot(x - 22, z - 22) < 15.0) continue
    const s = .5 + rng() ** 2.3 * 6.2, y = height(x, z)
    props.add(props.stone, i % 5 ? shaded : golden, x, y + s * .02, z, s * 1.74, s * .75, s * 1.25, rng() * 3.14, 124)
  }
  for (const side of [-1, 1]) for (let i = 0; i < 13; i++) {
    const x = side * (12.2 + i * 4.55 + rng() * 4.1), z = -111 - rng() * 16 - i * .47
    const h = (i < 3 ? 29 : 14) + rng() * 24
    const y = height(x, z), q = quatY(rng() * 5).multiply(new T.Quaternion().setFromEuler(new T.Euler(-.12, 0, side * .11)))
    const rock=buttes[i%3]
    props.add(rock,shaded,x,y+h*.25,z,14+rng()*10,h*1.4,16+rng()*7,q,290)
    if(i<3)props.solid(rock,x,y+h*.25,z,13,h*1.37,16,q)
  }
  const slope = new T.Vector2(), tmp = new T.Vector3()
  let time = 0, nextDust = 0, contact = false, pulses = 0, sliding = false, trapped = false, touchedAt = -10
  return {
    movement(input) {
      const { pos: p, velocity: v, wish, grounded, sprint } = input
      const gx = vortex.x - p.x, gz = vortex.y - p.z, dist = Math.hypot(gx, gz)
      const drag = 1 - smooth(vortex.z * .58, vortex.z * 1.06, dist)
      if (drag > .01 && grounded) {
        const pull = Math.min(2.9, dist * .72) * drag * (sprint ? .42 : 1)
        return { ...ordinaryMotion, quicksand: true, speed: 1 - drag * (sprint ? .27 : .63),
          traction: 1 - drag * .35, sink: drag * .25,
          pushX: gx / Math.max(.1, dist) * pull, pushZ: gz / Math.max(.1, dist) * pull }
      }
      if (!grounded) return ordinaryMotion
      grade(height, p.x, p.z, slope)
      const angle = slope.length()
      if (angle < .195 || angle > .91) return ordinaryMotion
      slope.multiplyScalar(-1 / angle)
      const downhill = slope.x * wish.x + slope.y * wish.z, inertia = slope.x * v.x + slope.y * v.z
      if (downhill < .29 && (inertia < 3.35 || downhill < -.37)) return ordinaryMotion
      const push = 4.9 + smooth(.19, .85, angle) * 7
      return { ...ordinaryMotion, pushX: slope.x * push, pushZ: slope.y * push, speed: 1.68, traction: .58, sliding: true }
    },
    update(dt, t, p, v, cam, frame) {
      time = t
      if (frame.mode === 'fly') { tracks.time.value = t; cloth.update(dt, t, p, cam.position, .86); return }
      const { motion } = frame
      sliding = motion.sliding
      trapped = motion.quicksand
      const touching = cloth.update(dt, t, p, cam.position, .86 + (sliding ? .28 : 0))
      if (touching && !contact) {
        particles.spray('dust', p, 20, '#daba88', .84, 1.5, 1.46, .56, 1.9, .6, .48)
        ctx.play('sand'); pulses++; touchedAt = time
      }
      contact = touching
      tracks.move(t, p, v, frame.grounded, sliding, false)
      nextDust -= dt
      if (nextDust > 0) return
      if (sliding || trapped) {
        tmp.set(p.x - v.x * .12, p.y + .14, p.z - v.z * .12)
        particles.spray('dust',tmp,sliding?13:5,'#f1bd70',.46,1.21,1.42,.54,-v.x*.27,-v.z*.27,.16)
        if(sliding)particles.spray('ember',tmp,5,'#ffcb7b',.27,1.12,.80,.052,-v.x*.34,-v.z*.34,.27)
        nextDust = sliding ? .038 : .10
      } else {
        tmp.set(p.x + (rng() - .5) * 24, p.y + .54, p.z + (rng() - .5) * 21)
        tmp.y = height(tmp.x, tmp.z) + .32
        particles.spray('dust',tmp,6,'#c4986d',4.8,.52,2.40,.30,4.0,-.55,.03)
        nextDust = .29
      }
    },
    slash(slash) {
      const n = cloth.disturb(slash), hit = markers.some((p) => affects(slash, p, 5))
      tmp.copy(slash.origin).addScaledVector(slash.forward, 1.8)
      particles.spray('dust', tmp, n || hit ? 28 : 12, '#eac181', 1.2, 1.47, 1.2, .57, slash.forward.x * 2.32, slash.forward.z * 2.32, .36)
      if (n || hit) { pulses += Math.max(1, n); touchedAt = time; ctx.play('sand') }
    },
    activity() {
      return { name: trapped ? '流沙拖拽 · 跳跃或冲刺脱困' : sliding ? '冲沙滑行' :
        time - touchedAt < 2.5 ? '风幡 · 沙尘扰动' : '自由探索',
      surface: trapped ? '流沙' : '风纹沙丘', lit: 0, disturbed: pulses, prints: tracks.count, splashes: 0 }
    },
  }
}

