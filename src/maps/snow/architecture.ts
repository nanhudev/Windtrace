import * as T from 'three'
import { Fires, Hangings } from '../shared/interactive'
import type { OutdoorContext } from '../shared/outdoor'
import { meshAt, quatY } from '../shared/props'
import { archGeometry, bridge } from '../shared/structures'
import { mix } from '../shared/terrain'
import { ledge } from './terrain'

export function snowStructures(ctx: OutdoorContext, fires: Fires, cloth: Hangings) {
  const { root, props, materials, height } = ctx
  const wood = materials.surface('wood', { color: '#b1a69d' })
  const stone = materials.surface('basalt')
  const frost = materials.surface('ice', { color: '#d7e6f1' })
  const red = materials.surface('cloth', { color: '#d64f40', side: T.DoubleSide, vertexColors: true })
  const gold = materials.surface('cloth', { color: '#e29b70', side: T.DoubleSide, vertexColors: true })
  const rim = new T.CylinderGeometry(.50, .31, 1, 9)
  const base = new T.CylinderGeometry(.36, .50, 1, 8)
  function banner(x: number, z: number, h = 3.7, yaw = .2, ochre = false) {
    const y = height(x, z), anchor = new T.Vector3(x, y + h, z)
    props.add(props.trunk, wood, x, y + h * .45, z, .27, h * 1.13, .27, yaw, 168)
    const l = new T.Vector3(-.74, .03, 0).applyQuaternion(quatY(yaw)).add(anchor)
    const r = new T.Vector3(.74, .03, 0).applyQuaternion(quatY(yaw)).add(anchor)
    props.beam(l, r, .105, .105, wood, 164)
    cloth.add(ochre ? gold : red, anchor, 1.1, h * .74, yaw, true)
  }
  function brazier(x: number, z: number, on = false) {
    const y = height(x, z)
    props.add(base, frost, x, y + .13, z, 1.43, .36, 1.35)
    props.add(base, stone, x, y + .49, z, .74, .71, .71)
    props.add(rim, stone, x, y + .87, z, 1.21, .31, 1.17)
    props.add(rim, frost, x, y + 1.02, z, 1.24, .12, 1.26)
    props.add(props.cube, wood, x - .10, y + 1.08, z, .65, .13, .24, .27)
    props.add(props.cube, wood, x + .09, y + 1.13, z, .62, .12, .22, -.51)
    props.cylinder(x, y + .55, z, .43, .58)
    fires.add(root, x, y + 1.15, z, on)
  }
  function walkways() {
    const length = ledge.curve.getLength(), n = Math.floor(length / .58)
    for (let i = 0; i < n; i++) {
      const u = (i + .5) / n, p = ledge.curve.getPointAt(u), d = ledge.curve.getTangentAt(u)
      const a = Math.atan2(d.x, d.z), width = 3.12 + Math.sin(i * 1.43) * .22
      props.add(props.cube, wood, p.x, p.y - .12, p.z, width, .27, .614, a, 185)
      props.box(p.x, p.y - .12, p.z, width * .5, .135, .304, a)
      if (i % 6 !== 0) continue
      const next = ledge.curve.getPointAt(Math.min(1, u + 6 / n))
      for (const s of [-1, 1]) {
        const q = new T.Vector3(p.x + d.z * 1.44 * s, p.y + 1.0, p.z - d.x * 1.44 * s)
        const foot = q.clone().add(new T.Vector3(0, -1.26, 0))
        const rock = foot.clone().add(new T.Vector3(0, -6.4, 0))
        props.beam(foot, q, .18, .20, wood, 173)
        if (i % 12 === 0) {
          rock.x += s * 1.10
          props.beam(foot, rock, .33, .36, wood, 197)
        }
        if (s === 1 || i % 18 === 0) {
          const rail = new T.Vector3(next.x + d.z * 1.42 * s, next.y + .74, next.z - d.x * 1.42 * s)
          const top = q.clone().add(new T.Vector3(0, -.22, 0))
          props.beam(top, rail, .13, .17, wood, 175, props.cube, true)
        }
        if (i % 18 === 0 && s === 1) {
          cloth.add(red, q, .37, .61, a, true)
        }
      }
    }
    const center = new T.Vector3(-11, 59.92, -58.0)
    bridge(ctx, center, 0, 22, 3.8, stone, 'stone', [11, 12, 13])
    const ruinedArch = archGeometry(11, 8.1, 1.16, 1.20)
    for (const offset of [-1.35, 1.35]) {
      meshAt(root, ruinedArch, stone, center.x + offset, center.y - 9.06, center.z - 5.4, .75, .82, 1, Math.PI / 2)
      meshAt(root, ruinedArch, frost, center.x + offset, center.y - 11.43, center.z + 4.6, .76, .95, .92, Math.PI / 2)
    }
    for (const side of [-1, 1]) {
      const z = center.z + side * 10.77, floor = height(-11, z + side * 3.8)
      for (let i = 0; i < 6; i++) {
        const t = i / 5, y = mix(center.y - .31, floor, t)
        props.add(props.cube, stone, -11, y - .12, z + (i + .05) * .7 * side, 3.9, .27, .77)
        props.box(-11, y - .12, z + (i + .05) * .7 * side, 1.95, .135, .39)
      }
    }
  }
  function altar() {
    const x = 18, y = 94, z = -145
    for (let i = 0; i < 5; i++) {
      const d = 12 - i * 1.65
      props.add(base, i % 2 ? frost : stone, x, y + .30 + i * .33, z, d, .47, d, Math.PI / 8, 230)
      props.cylinder(x, y + .30 + i * .33, z, d * .460, .22)
    }
    for (let i = 0; i < 7; i++) {
      const a = i / 7 * Math.PI * 1.32 - Math.PI * 1.17
      const rx = x + Math.cos(a) * 7.32, rz = z + Math.sin(a) * 5.85
      const h = 3.7 + Math.sin(i * .49) ** 2 * 2.9
      const q = quatY(-a).multiply(new T.Quaternion().setFromEuler(new T.Euler(.13, 0, -.10)))
      props.add(props.stone, stone, rx, y + h * .37, rz, 1.63, h * 1.19, 1.3, q, 225)
      props.solid(props.stone, rx, y + h * .37, rz, 1.63, h * 1.19, 1.3, q)
    }
    props.add(props.stone, stone, x, y + 4.19, z - 3.1, 3.85, 7.59, 2.43, .14, 232)
    props.solid(props.stone, x, y + 4.19, z - 3.1, 3.85, 7.59, 2.43, .14)
    props.add(rim, frost, x, y + 3.20, z - 1.62, .75, 1.75, .27, .16, 215)
    banner(12.9, -138.1, 5.9, .15)
    banner(23.2, -137.4, 6.4, -.38)
    brazier(21.5, -137.0, true)
  }
  return { banner, brazier, walkways, altar, frost, stone, wood }
}

