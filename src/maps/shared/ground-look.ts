import type * as T from 'three'
import { finishes, type Materials, type Surface } from './materials'
import { shadeSurface } from './surface-shader'
import type { Tracks } from './tracks'

export interface GroundLook {
  surface: Surface
  stone?: Surface
  tracks?: Tracks
  vortex?: T.Vector3
}

export function groundMaterial(materials: Materials, look: GroundLook) {
  const material = materials.surface(look.surface, { color: 0xffffff, vertexColors: true })
  shadeSurface(material, materials.atmosphere, {
    worldGround: true, stone: look.stone ? finishes[look.stone] : undefined,
    tracks: look.tracks, vortex: look.vortex,
  })
  return material
}
