import * as T from 'three'
import { clamp, fract, hash, mix, smooth } from './terrain'

export type Surface = 'soil' | 'granite' | 'lacquer' | 'bark' | 'sand' | 'sandstone' | 'snow' |
  'basalt' | 'ice' | 'wood' | 'cloth'
interface Profile {
  low: string
  high: string
  rough: [number, number]
  normal: number
  relief: (u: number, v: number, n: number, grit: number) => number
}
const grain = (u: number, v: number, cycles: number) =>
  Math.cos(2 * Math.PI * (u * cycles + Math.sin(v * 2 * Math.PI) * 0.28))
const strata = (u: number, v: number, cycles: number) =>
  Math.sin(2 * Math.PI * (v * cycles + Math.sin(u * 2 * Math.PI) * 0.32))
const ripple = (u: number, v: number) => {
  const f = fract(v * 19 + Math.sin(u * Math.PI * 2) * 0.57 + Math.sin((u * 3 + v * 2) * Math.PI * 2) * 0.11)
  const crest = Math.pow(f < 0.79 ? f / 0.79 : (1 - f) / 0.21, 1.42)
  return crest * 0.78 + strata(u, v, 31) * 0.16
}
const profiles: Record<Surface, Profile> = {
  soil: { low: '#45443c', high: '#9ca084', rough: [0.67, 0.96], normal: 1.25,
    relief: (_u, _v, n, grit) => n * 0.88 + grit * 0.36 },
  granite: { low: '#5a6365', high: '#b8bebc', rough: [0.64, 0.96], normal: 1.4,
    relief: (u, v, n, grit) => n * 0.72 - (1 - smooth(0.05, 0.32, n)) * 0.55 + strata(u, v, 7) * 0.12 + grit * 0.38 },
  lacquer: { low: '#722a24', high: '#eb7150', rough: [0.39, 0.85], normal: 1.15,
    relief: (u, v, n, grit) => grain(u, v, 24) * 0.25 + n * 0.33 + grit * 0.13 -
      (1 - smooth(0.15, 0.34, n)) * 0.42 },
  bark: { low: '#3c3029', high: '#89735d', rough: [0.71, 0.97], normal: 1.55,
    relief: (u, v, n, grit) => Math.pow(Math.abs(grain(u, v, 14)), 3) * 0.66 + grain(u, v, 39) * 0.20 + n * 0.28 + grit * 0.20 },
  sand: { low: '#bd7950', high: '#f7cd82', rough: [0.57, 0.91], normal: 1.24,
    relief: (u, v, n, grit) => ripple(u, v) * (0.48 + n * 0.37) + n * 0.18 + grit * 0.15 },
  sandstone: { low: '#795144', high: '#cda782', rough: [0.62, 0.96], normal: 1.40,
    relief: (u, v, n, grit) => strata(u, v, 12) * 0.24 + n * 0.35 - (1 - smooth(0.13, 0.34, n)) * 0.75 + grit * 0.27 },
  snow: { low: '#a4bcce', high: '#f4eee0', rough: [0.44, 0.86], normal: 1.32,
    relief: (u, v, n, grit) => ripple(u + v * 0.12, v) * (0.08 + n * 0.27) + n * 0.61 + grit * 0.23 },
  basalt: { low: '#313e4c', high: '#838997', rough: [0.58, 0.97], normal: 1.55,
    relief: (u, v, n, grit) => grain(u, v, 15) * 0.22 + strata(u, v, 9) * 0.24 + n * 0.46 + grit * 0.28 },
  ice: { low: '#537696', high: '#bcdae1', rough: [0.31, 0.78], normal: 1.40,
    relief: (u, v, n, grit) => smooth(0.60, 1, Math.abs(strata(u, v, 9) * grain(u, v, 8))) * -0.42 +
      strata(u, v, 15) * 0.12 + n * 0.42 + grit * 0.24 },
  wood: { low: '#4b3530', high: '#a38260', rough: [0.51, 0.95], normal: 1.24,
    relief: (u, v, n, grit) => grain(u, v, 18) * 0.22 + grain(u, v, 43) * 0.15 + n * 0.32 + grit * 0.17 -
      (1 - smooth(0.15, 0.30, n)) * 0.41 },
  cloth: { low: '#88807a', high: '#f6e6cb', rough: [0.62, 0.94], normal: 0.82,
    relief: (u, v, n, grit) => grain(u, v, 64) * 0.15 + strata(u, v, 76) * 0.15 + n * 0.2 + grit * 0.08 },
}
const size = 512
function periodicNoise(u: number, v: number, period: number) {
  const x = u * period, y = v * period, ix = Math.floor(x), iy = Math.floor(y)
  const f = smooth(0, 1, x - ix), g = smooth(0, 1, y - iy)
  const a = ix % period, b = iy % period, c = (a + 1) % period, d = (b + 1) % period
  return mix(mix(hash(a, b), hash(c, b), f), mix(hash(a, d), hash(c, d), f), g)
}
function texture(data: Uint8Array, color = false) {
  const map = new T.DataTexture(data, size, size)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.minFilter = T.LinearMipmapLinearFilter
  map.magFilter = T.LinearFilter
  map.generateMipmaps = true
  map.anisotropy = 8
  if (color) map.colorSpace = T.SRGBColorSpace
  map.needsUpdate = true
  return map
}

export function makeMaterials() {
  const maps = new Map<Surface, { albedo: T.DataTexture; normal: T.DataTexture; roughness: T.DataTexture }>()
  const materials = new Set<T.Material>()
  function surface(kind: Surface, options: T.MeshStandardMaterialParameters = {}) {
    const p = profiles[kind]
    let set = maps.get(kind)
    if (!set) {
      const count = size * size
      const albedo = new Uint8Array(count * 4), normal = new Uint8Array(count * 4)
      const roughness = new Uint8Array(count * 4), h = new Float32Array(count)
      const low = new T.Color(p.low).convertLinearToSRGB(), high = new T.Color(p.high).convertLinearToSRGB()
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const i = y * size + x, k = i * 4, u = x / size, v = y / size
          const grit = hash(x, y)
          const n = periodicNoise(u, v, 9) * 0.48 + periodicNoise(u, v, 37) * 0.32 + periodicNoise(u, v, 89) * 0.20
          const relief = p.relief(u, v, n, grit)
          h[i] = relief
          let tone = clamp(0.17 + n * 0.54 + relief * 0.29 + grit * 0.11)
          if (kind === 'lacquer') tone -= (1 - smooth(0.16, 0.32, n)) * 0.29
          const moss = kind === 'granite' ? smooth(0.62, 0.77, n) * 0.43 : 0
          albedo[k] = 255 * mix(mix(low.r, high.r, tone), 0.31, moss)
          albedo[k + 1] = 255 * mix(mix(low.g, high.g, tone), 0.43, moss)
          albedo[k + 2] = 255 * mix(mix(low.b, high.b, tone), 0.26, moss)
          albedo[k + 3] = 255
          roughness[k] = roughness[k + 1] = roughness[k + 2] = 255 * mix(p.rough[0], p.rough[1], clamp(n * 0.64 + grit * 0.33 + moss))
          roughness[k + 3] = 255
        }
      }
      const at = (x: number, y: number) => h[((y + size) % size) * size + (x + size) % size]
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const du = 3 * (at(x + 1, y - 1) - at(x - 1, y - 1) + at(x + 1, y + 1) - at(x - 1, y + 1)) +
            10 * (at(x + 1, y) - at(x - 1, y))
          const dv = 3 * (at(x - 1, y + 1) - at(x - 1, y - 1) + at(x + 1, y + 1) - at(x + 1, y - 1)) +
            10 * (at(x, y + 1) - at(x, y - 1))
          const nx = -du * p.normal / 9, ny = -dv * p.normal / 9, inv = 1 / Math.hypot(nx, ny, 1)
          const i = (y * size + x) * 4
          normal.set([(nx * inv + 1) * 127.5, (ny * inv + 1) * 127.5, (inv + 1) * 127.5, 255], i)
        }
      }
      set = { albedo: texture(albedo, true), normal: texture(normal), roughness: texture(roughness) }
      maps.set(kind, set)
    }
    const material = new T.MeshStandardMaterial({
      map: set.albedo, normalMap: set.normal, roughnessMap: set.roughness, roughness: 1, metalness: 0,
      ...options,
    })
    materials.add(material)
    return material
  }
  return {
    surface,
    dispose() {
      for (const m of materials) m.dispose()
      for (const set of maps.values()) for (const t of Object.values(set)) t.dispose()
    },
  }
}
export type Materials = ReturnType<typeof makeMaterials>

