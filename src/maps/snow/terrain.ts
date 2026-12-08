import { Color } from 'three'
import { fractal, mix, route, smooth, type GroundPaint } from '../shared/terrain'
import type { Waypoint } from '../types'

export const ledgePoints = [[-44, 33.6, 38], [-53, 37.4, 24], [-53, 41, 12], [-50, 45, 1], [-47, 47.8, -8]] as const
export const ledge = route(ledgePoints)
export const climb = route([[15, 7.3, 133], [12, 10.9, 113], [-3, 16.5, 93], [-18, 22.2, 72],
  [-28, 27.3, 54], ...ledgePoints, [-40, 51.2, -24], [-19, 55.8, -42], [-11, 59.85, -49],
  [-11, 60, -58], [-10, 60.15, -68], [-19, 67.1, -89], [-23, 72.9, -106], [-4, 81.2, -116],
  [14, 91.6, -126], [18, 94, -136], [18, 94, -144]])
export const valley = route([[-18, 22.2, 72], [6, 24.1, 56], [34, 27.7, 38],
  [46, 34.9, 14], [37, 41.0, -14], [20, 48.5, -31], [0, 54.0, -43], [-11, 59.85, -49]])
export const spur = route([[-19, 55.8, -42], [-27, 58, -49], [-32, 60.0, -59], [-30, 61.5, -70], [-19, 62, -74]])
export const waypoints: readonly Waypoint[] = [
  { id: 'foothill', name: '冻松山麓', at: [15, 7.27, 132], look: [-11, 76] },
  { id: 'fork', name: '分岔路标', at: [-17.5, 22.17, 72.5], look: [-35, 49] },
  { id: 'walkway', name: '悬崖栈道', at: [-52.93, 37.42, 24.2], look: [-51, -1] },
  { id: 'valley', name: '冰谷背风道', at: [36, 28.25, 35], look: [44, 8] },
  { id: 'broken-bridge', name: '残桥冰脊', at: [-11.14, 59.81, -47.9], look: [-10.9, -61.5], camera: { distance: 7.6, pitch: .23 } },
  { id: 'wind', name: '高脊风口', at: [-11.8, 66.3, -88.5], look: [-22, -104] },
  { id: 'shelter', name: '避风火盆', at: [-13.24, 65.14, -83.98], look: [-16.5, -87.8], camera: { distance: 5.9, pitch: .22 } },
  { id: 'summit', name: '雪山祭坛', at: [16.3, 93.11, -131.3], look: [18, -146] },
]

export function height(x: number, z: number) {
  const upland = smooth(139, -140, z) * 55
  const stone = fractal(x * .022, z * .023)
  const drift = Math.sin(x * .071 + z * .027 + 2.1) * Math.cos(x * .022 - z * .077)
  const cathedral = Math.exp(-(((x - 22) / 52) ** 2 + ((z + 133) / 42) ** 2)) * 37
  let h = 4.1 + upland + cathedral + (stone - .39) * 15 + drift * 4.7
  const a = climb.at(x, z, 23), b = valley.at(x, z, 19)
  h = mix(h, b.y, 1 - smooth(3.0, 17.7, b.d))
  h = mix(h, a.y, 1 - smooth(2.9, 22, a.d))
  const dock = ledge.at(x, z, 15)
  const platformGap = smooth(38, 30, z) * smooth(-8, 2, z)
  const cliff = 7.5 + 2.4 * Math.sin(z * .14)
  h -= platformGap * (1 - smooth(2, 11, dock.d)) * cliff
  const valleyDepth = 11.1 * (1 - smooth(2.6, 9.8, b.d - 3.2)) *
    smooth(48, 31, z) * smooth(-25, -12, z)
  h -= valleyDepth * smooth(3.3, 7.0, b.d)
  const fault = 1 - smooth(4.1, 9.4, Math.abs(z + 58 - x * .025))
  h -= fault * (12.2 + 10.2 * (1 - smooth(14, 57, Math.abs(x + 8))))
  const bypass = spur.at(x, z, 8)
  h = mix(h, bypass.y, (1 - smooth(1.6, 7.4, bypass.d)) * smooth(-42, -46, z) * smooth(-76, -73, z))
  const terrace = Math.max(Math.abs(x - 18) - 9.4, Math.abs(z + 143) - 6.8)
  return mix(h, 94, 1 - smooth(0, 10, terrace))
}
const clean = new Color('#f4f3fc'), cobalt = new Color('#a8c5df'), granite = new Color('#a0afc4'), path = new Color('#dae9ee')
export const paint: GroundPaint = (x, y, z, angle, c) => {
  const drift = fractal(x * .105 + 32, z * .092)
  const track = Math.min(climb.at(x, z, 10).d, valley.at(x, z, 10).d)
  c.copy(clean).lerp(cobalt, smooth(.37, .73, drift) * .61)
    .lerp(granite, smooth(.58, 1.5, angle) * .69).lerp(path, (1 - smooth(1.2, 5.4, track)) * .59)
    .multiplyScalar(.88 + smooth(8, 65, y) * .12)
}

