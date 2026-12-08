import * as T from 'three'
import { legacyHeight, texKinds, vegetationProfiles } from './recipes.mjs'

export interface SurfaceRecipe {
  size: number
  tile?: boolean
  strength?: number
  kernel?: 'central' | 'sobel' | 'scharr'
  invertNormalY?: boolean
  sample(x: number, y: number): {
    height: number
    color: readonly [number, number, number]
    roughness: number
    ao: number
    metalness?: number
  }
}

const surfaces = new Map<string, { base: T.DataTexture; normal: T.DataTexture; orm: T.DataTexture }>()

export function surfaceMaps(key: string, recipe: SurfaceRecipe, flipY = true) {
  const id = key + '/' + flipY
  const cached = surfaces.get(id)
  if (cached) return cached
  const other = surfaces.get(key + '/' + !flipY)
  if (other) {
    const oriented = (texture: T.DataTexture) => {
      const result = texture.clone()
      result.flipY = flipY
      result.needsUpdate = true
      return result
    }
    const result = { base: oriented(other.base), normal: oriented(other.normal), orm: oriented(other.orm) }
    surfaces.set(id, result)
    return result
  }

  const { size, tile = true, strength = 1, kernel = 'scharr' } = recipe
  const heights = new Float32Array(size * size)
  const base = new Uint8Array(heights.length * 4), normal = new Uint8Array(base.length), orm = new Uint8Array(base.length)
  const byte = (value: number) => Math.round(Math.max(0, Math.min(255, value)))
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) {
    const sample = recipe.sample(x, y), p = i * 4
    heights[i] = sample.height
    base[p] = byte(sample.color[0])
    base[p + 1] = byte(sample.color[1])
    base[p + 2] = byte(sample.color[2])
    base[p + 3] = normal[p + 3] = orm[p + 3] = 255
    orm[p] = byte(sample.ao * 255)
    orm[p + 1] = byte(sample.roughness * 255)
    orm[p + 2] = byte((sample.metalness ?? 0) * 255)
  }
  const bound = (n: number) => tile ? (n + size) % size : Math.max(0, Math.min(size - 1, n))
  const at = (x: number, y: number) => heights[bound(y) * size + bound(x)]
  const edge = kernel === 'scharr' ? 3 : kernel === 'sobel' ? 1 : 0
  const center = kernel === 'scharr' ? 10 : kernel === 'sobel' ? 2 : 1
  const weight = strength / (center + 2 * edge)
  for (let y = 0, p = 0; y < size; y++) for (let x = 0; x < size; x++, p += 4) {
    const a = at(x - 1, y - 1), b = at(x + 1, y - 1), c = at(x - 1, y + 1), d = at(x + 1, y + 1)
    const dx = weight * (center * (at(x - 1, y) - at(x + 1, y)) + edge * (a + c - b - d))
    const dy = weight * (center * (at(x, y - 1) - at(x, y + 1)) + edge * (a + b - c - d)) * (recipe.invertNormalY ? -1 : 1)
    const length = 127 / Math.hypot(dx, dy, 1)
    normal[p] = byte(128 + dx * length)
    normal[p + 1] = byte(128 + dy * length)
    normal[p + 2] = byte(128 + length)
  }
  const make = (pixels: Uint8Array, color = false) => {
    const texture = new T.DataTexture(pixels, size, size)
    texture.colorSpace = color ? T.SRGBColorSpace : T.NoColorSpace
    texture.wrapS = texture.wrapT = tile ? T.RepeatWrapping : T.ClampToEdgeWrapping
    texture.magFilter = T.LinearFilter
    texture.minFilter = T.LinearMipmapLinearFilter
    texture.anisotropy = 4
    texture.generateMipmaps = true
    texture.flipY = flipY
    texture.needsUpdate = true
    return texture
  }
  const result = { base: make(base, true), normal: make(normal), orm: make(orm) }
  surfaces.set(id, result)
  return result
}

const profiles = new Map<string, SurfaceRecipe>()
export function authoredSurface(kind: string, flipY = true) {
  let profile = profiles.get(kind)
  if (!profile) {
    const plant = vegetationProfiles[kind]
    if (plant) {
      const { size, tile, detail, sample } = plant
      profile = { size, tile, kernel: 'central', invertNormalY: true, strength: detail,
        sample: (x, y) => sample((x + .5) / size, (y + .5) / size) }
    } else {
      if (!texKinds.includes(kind)) throw new Error('Unknown texture recipe ' + kind)
      const { size, heights } = legacyHeight(kind)
      profile = { size, kernel: 'central', strength: .85 * 125 / 127, sample: (x, y) => {
        const height = heights[y * size + x]
        const base = (kind === 'linen' ? 243 : 239) + height * (kind === 'linen' ? 17 : kind === 'grass' ? 20 : 39)
        return { height, color: [base + 2, base, base - 3], ao: (234 + height * 54) / 255,
          roughness: (221 + height * 78) / 255, metalness: 1 }
      } }
    }
    profiles.set(kind, profile)
  }
  return surfaceMaps(kind, profile, flipY)
}

export function surfaceMaterial(kind: string, roughness: number, metalness = 0) {
  const { base, normal, orm } = authoredSurface(kind)
  return new T.MeshStandardMaterial({
    map: base, normalMap: normal, roughnessMap: orm, metalnessMap: orm, aoMap: orm,
    roughness, metalness, normalScale: new T.Vector2(.44, .44), vertexColors: true, side: T.DoubleSide,
  })
}
