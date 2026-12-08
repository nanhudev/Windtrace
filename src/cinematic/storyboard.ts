import { PerspectiveCamera, Vector3 } from 'three'
import type { OpeningCue } from '../game/audio'
import { height, meadowSpawn, roadCenter, towerSite } from '../world/terrain'
import type { Point, Timeline } from './director'

export type OpeningEvent =
  | { kind: 'wind'; strength: number; duration: number }
  | { kind: 'sound'; cue: OpeningCue }
  | { kind: 'pose'; sheath: boolean }

const above = (x: number, z: number, lift: number): Point => [x, height(x, z) + lift, z]
const road = (z: number, lift: number, offset = 0) => above(roadCenter(z) + offset, z, lift)
const pass = (x: number, z: number, lift: number) => above(meadowSpawn.x + x, meadowSpawn.z + z, lift)
const point = (v: Vector3): Point => [v.x, v.y, v.z]

export function storyboard(handoff: PerspectiveCamera): Timeline<OpeningEvent> {
  const end = handoff.position
  const endLook = handoff.getWorldDirection(new Vector3()).multiplyScalar(6).add(end)
  return {
    duration: 14.5,
    camera: [
      {
        // The road crosses the foreground from right to left before returning to the tower.
        at: 0,
        position: [[0, above(30, 90, 34)], [2.4, above(23, 75, 29)], [4.55, above(15, 61, 22)]],
        lookAt: [[0, road(-48, 12)], [2.4, road(-59, 13)], [4.55, road(-69, 14)]],
        fov: [[0, 58], [4.55, 53]],
      },
      {
        // Stay within the clear arch opening as the first vault passes over the camera.
        at: 4.55,
        position: [[0, road(-27, 3.1, -.8)], [1.9, road(-36, 3.5, -.6)],
          [3.55, road(-44, 3.8)], [4.8, road(-49, 3.65, .35)]],
        lookAt: [[0, road(-56, 5.9)], [2.55, road(-66, 6.2)],
          [4.8, above(towerSite.x, towerSite.z, towerSite.crown * .52)]],
        fov: [[0, 54], [4.8, 57]],
      },
      {
        // The ridge looks back through the same three gates. Settle into the live lens.
        at: 9.35,
        position: [[0, pass(-3.65, 4.85, 2.25)], [2.1, pass(-2.5, 5.7, 2.42)],
          [3.8, pass(-.05, 5.85, 2.72)], [4.95, point(end)]],
        lookAt: [[0, pass(.35, -2.0, 1.55)], [2.1, pass(.5, -2.35, 1.51)],
          [3.8, pass(.73, -1.7, 1.48)], [4.95, point(endLook)]],
        fov: [[0, 49], [2.1, 54], [4.95, handoff.fov]],
      },
    ],
    letterbox: [[0, 0], [.78, 1], [11.85, 1], [14.3, 0]],
    ink: [[0, 1], [.62, 0], [4.29, 0], [4.55, 1], [4.78, 0],
      [9.1, 0], [9.35, 1], [9.59, 0], [14.5, 0]],
    captions: [
      { from: .65, to: 4.25, text: '故乡从地图上消失之后，风还记得那条路。' },
      { from: 5, to: 8.85, text: '幡已易色，石上犹有归人的辙。' },
      { from: 10, to: 12.05, text: '北风过塔，一剑无声。' },
      { from: 12.53, to: 14.46, text: '第一章 · 风息草原', placement: 'chapter' },
    ],
    events: [
      [.13, { kind: 'wind', strength: .72, duration: 3.9 }],
      [2.78, { kind: 'sound', cue: 'bell' }],
      [4.78, { kind: 'wind', strength: .92, duration: 3.65 }],
      [9.68, { kind: 'pose', sheath: true }],
      [10.32, { kind: 'sound', cue: 'sheath' }],
      [10.8, { kind: 'wind', strength: .31, duration: 2.8 }],
      [11.9, { kind: 'pose', sheath: false }],
    ],
  }
}
