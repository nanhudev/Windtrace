import { Color } from 'three'
import { fractal, mix, route, smooth, type GroundPaint } from '../shared/terrain'
import type { Waypoint } from '../types'

export const main = route([
  [0, 2.4, 79], [0, 3.2, 63], [-7, 5, 49], [-19, 8.3, 31], [-19, 12, 14], [-9, 16, -1],
  [3, 20, -15], [-4, 25, -33], [-3, 29.8, -46], [0, 33.9, -57], [0, 36.3, -65], [0, 36.3, -75],
])
export const forest = route([[-19, 8.3, 31], [-1, 8.1, 36], [12, 9.2, 26], [25, 10.35, 14],
  [26, 13.6, -1], [21, 18.5, -16], [10, 21.4, -24], [-4, 25, -33]])
export const stream = route([[62, 13.5, 28], [45, 11.6, 22], [34, 10.48, 18], [24, 10.05, 14], [14, 8.6, 9], [8, 7, 4]])
export const waypoints: readonly Waypoint[] = [
  { id: 'foothill', name: '山门', at: [0, 2.4, 76], look: [-2, 51], camera: { distance: 9.1, pitch: .07 } },
  { id: 'gates', name: '千鸟居', at: [-16.8, 7.18, 37], look: [-20, 18], camera: { distance: 5.1, pitch: .01 } },
  { id: 'forest', name: '杉林分岔', at: [-1.5, 8.1, 36], look: [22, 18] },
  { id: 'brook', name: '石桥溪涧', at: [21.35, 10.02, 21.46], look: [26.80, 9.88], camera: { distance: 5.2, pitch: .23 } },
  { id: 'summit', name: '主殿露台', at: [1.7, 34.16, -59], look: [-.6, -81], camera: { distance: 8.6, pitch: .025 } },
  { id: 'overlook', name: '杉海回望', at: [12.9, 35.90, -62.9], look: [-20, 43], camera: { distance: 5.5, pitch: .26 } },
]
export function height(x: number, z: number) {
  const spine = 37 * Math.exp(-(((x + 5) / 49) ** 2) - ((z + 62) / 57) ** 2)
  const flank = 15 * Math.exp(-(((x - 54) / 30) ** 2) - ((z + 13) / 52) ** 2)
  let y = 0.4 + spine + flank + (fractal(x * .043, z * .039) - .51) * 7.1 +
    Math.cos(x * .12 + z * .06) * Math.sin(z * .105) * 1.8
  const primary = main.at(x, z, 21), side = forest.at(x, z, 15)
  y = mix(y, side.y + Math.min(1.8, side.d * .11), 1 - smooth(2.0, 14, side.d))
  y = mix(y, primary.y, 1 - smooth(2.3, 20.5, primary.d))
  const terrace = Math.max(Math.abs(x) - 14, Math.abs(z + 74) - 10)
  y = mix(y, 36.3, 1 - smooth(0, 12, terrace))
  const creek = stream.at(x, z, 8)
  const bed = creek.y - .44 + smooth(1.0, 2.3, creek.d) * .66
  y = mix(y, bed, 1 - smooth(2.1, 7.8, creek.d))
  return y
}
const soil = new Color('#a4b09a'), damp = new Color('#526b65'), track = new Color('#d8c6a3'), leaf = new Color('#b1835c')
export const paint: GroundPaint = (x, _y, z, slope, c) => {
  const n = fractal(x * .23, z * .25)
  const d = Math.min(main.at(x, z, 9).d * .76, forest.at(x, z, 9).d)
  c.copy(damp).lerp(soil, smooth(.18, .78, n))
    .lerp(leaf, smooth(.47, .78, fractal(x * .085 + 78, z * .13)) * .75)
    .lerp(track, (1 - smooth(1.4, 4, d)) * (1 - smooth(.55, 1.1, slope)))
}

