import { Color, Vector3 } from 'three'
import { fract, fractal, mix, route, smooth, type GroundPaint } from '../shared/terrain'
import type { Waypoint } from '../types'

export const vortex = new Vector3(22, 22, 11.6)
export const ridge = route([[-29, 18, 95], [-25, 23, 70], [-14, 29, 46], [-12, 23, 24],
  [-4, 17.5, 2], [-12, 14, -14], [-27, 23, -44], [-18, 31, -71], [2, 36, -96]])
export const ruins = route([[-29, 18, 95], [-5, 16.8, 74], [18, 14, 58], [34, 12.8, 38],
  [35, 12, 12], [29, 14, -13], [21, 18, -42], [4, 29, -72], [2, 36, -96]])
export const waypoints: readonly Waypoint[] = [
  { id: 'arrival', name: '沙脊入口', at: [-29, 18.1, 94], look: [-12, 43] },
  { id: 'ridge', name: '长坡滑沙', at: [-13.8, 29.1, 44.5], look: [-6, 4] },
  { id: 'aqueduct', name: '引水拱桥', at: [33.4, 12.93, 40.6], look: [29, 23], camera: { distance: 5.4, pitch: .19 } },
  { id: 'viaduct', name: '遗迹高路', at: [42.83, 21.77, 19.02], look: [27.8, 31.0], camera: { distance: 5.7, pitch: .28 } },
  { id: 'vortex', name: '流沙谷', at: [17.4, 8.98, 28.55], look: [22, 22], camera: { distance: 7.7, pitch: .72 } },
  { id: 'pass', name: '裂谷圣山', at: [2, 35.85, -93], look: [0, -128] },
]
export function height(x: number, z: number) {
  const wide = fractal(x * .013 + 7, z * .018 + 40)
  const phase = fract((z + Math.cos(x * .024) * 18 + 18 * Math.sin(x * .018 + z * .005) + wide * 25) / 52)
  const crest = (phase < .79 ? phase / .79 : (1 - phase) / .21) ** 1.75
  const cross = Math.pow(.5 + .5 * Math.sin(x * .091 + z * .052 + wide * 4.8), 3) * 5.5
  const far = Math.exp(-(((x + 7) / 66) ** 2 + ((z + 137) / 39) ** 2)) * 26
  let y = 9 + wide * 7 + crest * (8 + wide * 13) + cross + far +
    (fractal(x * .053, z * .052) - .47) * 1.24
  const a = ridge.at(x, z, 26), b = ruins.at(x, z, 17)
  y = mix(y, a.y - .09 * a.d + Math.cos(a.d * .22) * .17, 1 - smooth(2.9, 25.5, a.d))
  y = mix(y, b.y + Math.cos(b.d * .54) * .11, 1 - smooth(3.8, 15.8, b.d))
  const d = Math.hypot(x - vortex.x, z - vortex.y)
  const bowl = 7.95 + (d / vortex.z) ** 2 * 3.9
  return mix(y, bowl, 1 - smooth(vortex.z * .56, vortex.z * 1.64, d))
}
const apricot = new Color('#ffe2bf'), peach = new Color('#df9e86'), pale = new Color('#fff4db')
export const paint: GroundPaint = (x, y, z, slope, c) => {
  const n = fractal(x * .10, z * .074)
  c.copy(apricot).lerp(pale, smooth(.33, .74, n) * (.64 + smooth(17, 31, y) * .34))
    .lerp(peach, smooth(.37, .99, slope) * .43 + (1 - smooth(.25, .56, n)) * .22)
}

