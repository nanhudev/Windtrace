import { PerspectiveCamera, Vector3 } from 'three'
import type { OpeningCue } from '../game/audio'
import { archSites, campSites, spawnSite, towerSite, type Site } from '../world/chapter'
import { height } from '../world/terrain'
import type { Point, Timeline } from './director'

export type OpeningEvent =
  | { kind: 'wind'; strength: number; duration: number }
  | { kind: 'sound'; cue: OpeningCue }
  | { kind: 'pose'; sheath: boolean }

function above(site: Site, dx: number, dz: number, lift: number): Point {
  const x = site.x + dx, z = site.z + dz
  return [x, height(x, z) + lift, z]
}
const point = (v: Vector3): Point => [v.x, v.y, v.z]

export const openingFeet = new Vector3(...above(spawnSite, 0, 0, .04))
export function storyboard(handoff: PerspectiveCamera): Timeline<OpeningEvent> {
  const end = handoff.position
  const endLook = handoff.getWorldDirection(new Vector3()).multiplyScalar(6).add(end)
  const arch = archSites[1], road = campSites[0]
  // Look north throughout. A single receding crane move ties the close tower,
  // the arch silhouettes and the road into one space, then settles on the pass.
  return {
    duration: 14.5,
    camera: [{
      at: 0,
      position: [
        [0, above(towerSite, 12, 37, 25)], [1.9, above(arch, 21, -8, 21)],
        [4.1, above(arch, 12, 27, 18)], [6.8, above(road, 7, -5, 13)],
        [8.6, above(road, 0, 23, 10)], [9.9, above(spawnSite, -3, -15, 7.2)],
        [11.1, above(spawnSite, -3, -5.4, 4.7)], [12.3, above(spawnSite, -2.2, 1.7, 2.75)],
        [13.5, [end.x - .45, end.y + .12, end.z - .43]], [14.28, point(end)],
      ],
      lookAt: [
        [0, above(towerSite, -1, 0, towerSite.crown * .59)],
        [2, above(towerSite, -4, 6, towerSite.crown * .36)],
        [4.1, above(towerSite, -13, 22, 4)],
        [6.8, above(arch, -3, -8, 4.5)], [8.8, above(arch, 0, 13, 4.4)],
        [10.6, above(road, 0, 9, 2.85)], [12.1, above(spawnSite, 1, -11, 1.45)],
        [13.55, [endLook.x - .22, endLook.y + .14, endLook.z - .8]], [14.28, point(endLook)],
      ],
      fov: [[0, 47], [3.7, 53], [7.5, 62], [11.3, 66], [14.28, handoff.fov]],
    }],
    letterbox: [[0, 0], [.84, 1], [11.95, 1], [14.28, 0]],
    ink: [[0, .72], [.62, 0]],
    captions: [
      { from: .76, to: 4.12, text: '故乡从地图上消失之后，风还记得那条路。' },
      { from: 4.7, to: 7.64, text: '碑上无名，幡仍向北。' },
      { from: 8.36, to: 11.62, text: '旧道尽头，还有一声未答。' },
      { from: 12.04, to: 14.44, text: '第一章 · 风息草原', placement: 'chapter' },
    ],
    events: [
      [.13, { kind: 'wind', strength: .72, duration: 3.9 }],
      [2.58, { kind: 'sound', cue: 'bell' }],
      [4.39, { kind: 'wind', strength: .92, duration: 3.25 }],
      [8.74, { kind: 'pose', sheath: true }],
      [9.61, { kind: 'sound', cue: 'sheath' }],
      [10.7, { kind: 'wind', strength: .31, duration: 2.8 }],
      [11.83, { kind: 'pose', sheath: false }],
    ],
  }
}
