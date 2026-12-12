import type * as T from 'three'
import type RAPIER from '@dimforge/rapier3d-compat'
import type { Slash } from './shared/interactive'
import type { Point } from './shared/terrain'

export type MapId = 'shrine' | 'desert' | 'snow' | 'ash'
export type PreviewMode = 'walk' | 'fly'
export type MapSound = 'fire' | 'water' | 'bell' | 'leaf' | 'snow' | 'sand'
export interface Waypoint {
  readonly id: string
  readonly name: string
  readonly at: Point
  readonly look: readonly [x: number, z: number]
  readonly camera?: Readonly<{ distance: number; pitch: number }>
}
export interface MotionInput {
  readonly pos: T.Vector3
  readonly velocity: T.Vector3
  readonly wish: T.Vector3
  readonly grounded: boolean
  readonly sprint: boolean
  readonly time: number
}
export interface Traversal {
  pushX: number
  pushZ: number
  speed: number
  traction: number
  sink: number
  sliding: boolean
  wind: number
  sheltered: boolean
  quicksand: boolean
}
export const ordinaryMotion: Readonly<Traversal> = Object.freeze({
  pushX: 0, pushZ: 0, speed: 1, traction: 1, sink: 0, sliding: false, wind: 0, sheltered: false, quicksand: false,
})
export interface Activity {
  readonly name: string
  readonly surface: string
  readonly lit: number
  readonly disturbed: number
  readonly prints: number
  readonly splashes: number
}
export interface MapFrame {
  readonly grounded: boolean
  readonly motion: Readonly<Traversal>
  readonly mode: PreviewMode
  readonly footstep?: boolean
}
export interface WorldMapModule {
  readonly id: MapId | 'road'
  readonly name: string
  readonly subtitle?: string
  readonly size?: number
  height(x: number, z: number): number
  build(scene: T.Scene, renderer: T.WebGLRenderer, physics: RAPIER.World): void
  update(dt: number, time: number, playerPos: T.Vector3, playerVel: T.Vector3, cam: T.PerspectiveCamera, frame?: MapFrame): void
  getSpawn(): Waypoint
  getWaypoints(): readonly Waypoint[]
  movement?(input: MotionInput): Readonly<Traversal>
  slash?(slash: Slash): void
  activity?(): Activity
  /** Attenuation of the ambient wind bed near a still point, from 0 to 1. */
  windHush?(): number
  drainSounds?(): MapSound[]
  dispose(): void
}

