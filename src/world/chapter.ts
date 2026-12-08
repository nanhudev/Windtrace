import { TUNE } from '../core/config'

// Chapter one uses metres, with north along negative Z. Keep scenery, collision,
// cinematics and journey state on the same survey.
export type Site = Readonly<{ x: number; z: number }>
export const spawnSite = { x: 0, z: 72 } as const
export const towerSite = { x: 17, z: -119, crown: 17 } as const
export const overlookSite = { x: 12, z: -130 } as const
export const memorySite = { x: -62, z: -69 } as const

export const archSites = [
  { x: 3, z: -45 },
  { x: 4, z: -55 },
  { x: 6, z: -67 },
] as const

// Array positions are save-compatible camp indices.
export const campSites = [
  { x: 2, z: 20 },
  { x: -40, z: -29 },
  { x: 43, z: -32 },
  archSites[1],
  { x: -62, z: -64 },
  { x: 12, z: -108 },
] as const
export const chapterVistaDistance = TUNE.camera.far
