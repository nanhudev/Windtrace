import type * as T from 'three'
import type { Materials, Surface } from './materials'
import { shadeSurface } from './surface-shader'
import type { Tracks } from './tracks'

export interface GroundLook {
  surface: Surface
  tile: number
  stone?: Surface
  sparkle?: 'sand' | 'snow'
  tracks?: Tracks
  vortex?: T.Vector3
}

export function groundMaterial(materials: Materials, look: GroundLook) {
  const material = materials.surface(look.surface, { vertexColors: true })
  shadeSurface(material, materials.atmosphere, {
    scale: look.tile, triplanar: true, worldGround: true, weather: false,
    stone: look.stone ? materials.surface(look.stone) : undefined,
    sparkle: look.sparkle, tracks: look.tracks, vortex: look.vortex,
  })
  return material
}
