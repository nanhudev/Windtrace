import { png } from './sculpt.mjs'
import { vegetationProfiles as profiles } from '../src/procedural/recipes.mjs'
const wrap = (value, size) => ((value % size) + size) % size

export const vegetationKinds = Object.keys(profiles)
const cache = new Map()

export function vegetationMaps(kind) {
  if (cache.has(kind)) return cache.get(kind)
  const {size, detail, tile, sample} = profiles[kind]
  const field = Array.from({ length: size * size }, (_, i) =>
    sample(((i % size) + 0.5) / size, (Math.floor(i / size) + 0.5) / size),
  )
  const bound = n => tile ? wrap(n, size) : Math.min(size - 1, Math.max(0, n))
  const at = (x, y) => field[bound(y) * size + bound(x)]
  const result = {
    base: png(size, size, (x, y) => at(x, y).color),
    normal: png(size, size, (x, y) => {
      const nx = (at(x - 1, y).height - at(x + 1, y).height) * detail
      const ny = (at(x, y + 1).height - at(x, y - 1).height) * detail
      const length = Math.hypot(nx, ny, 1)
      return [128 + 127 * nx / length, 128 + 127 * ny / length, 128 + 127 / length]
    }),
    orm: png(size, size, (x, y) => [255 * at(x, y).ao, 255 * at(x, y).roughness, 0]),
  }
  cache.set(kind, result)
  return result
}
