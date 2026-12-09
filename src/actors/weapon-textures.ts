import { scharrNormals } from './traveler-weave'
import {
  DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RGBAFormat, SRGBColorSpace,
} from 'three'

const width = 96, height = 256
const clamp = (v: number) => Math.min(1, Math.max(0, v))
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}

function texture(bytes: Uint8Array, color = false) {
  const map = new DataTexture(bytes, width, height, RGBAFormat)
  map.colorSpace = color ? SRGBColorSpace : NoColorSpace
  map.magFilter = LinearFilter
  map.minFilter = LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.needsUpdate = true
  return map
}

// U crosses the blade from mune to ha. V follows the polish towards the point.
// Long, shallow strokes break up the reflection; the temper line affects only roughness.
export function steelMaps() {
  const color = new Uint8Array(width * height * 4)
  const orm = new Uint8Array(color.length)
  const relief = new Float32Array(width * height)
  for (let y = 0; y < height; y++) {
    const v = y / (height - 1)
    const temper = .754 + .021 * Math.sin(v * 18.5) + .007 * Math.sin(37 * v + .4)
    for (let x = 0; x < width; x++) {
      const u = x / (width - 1)
      const polished = smooth(.44, .96, u)
      const grain = .62 * Math.sin(112 * u + .66 * Math.sin(6 * v)) +
        .38 * Math.sin(179 * u + 1.1 * v)
      const hamon = Math.exp(-(((u - temper) / .023) ** 2))
      const kissaki = smooth(.885, .897, v - .009 * (u - .5))
      const roughness = .362 - .163 * polished - .025 * kissaki +
        .009 * grain + .019 * hamon
      const silver = 190 + 11 * polished + 1.2 * grain
      const i = 4 * (y * width + x)
      color.set([silver, silver + 3, silver + 5, 255], i)
      orm.set([Math.round(252 - 5*(1-polished) - 3*(1+grain)), Math.round(255 * roughness), 247, 255], i)
      relief[y * width + x] = .45 + .050*grain + .012*hamon + .008*kissaki
    }
  }
  return { base: texture(color, true), orm: texture(orm), normal: texture(scharrNormals(relief, width, height, 1.25, false)) }
}
