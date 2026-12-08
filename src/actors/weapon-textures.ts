import {
  ClampToEdgeWrapping,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RGBAFormat,
  SRGBColorSpace,
  type Texture,
} from 'three'

export type WeaponMaps = {
  base: Texture
  orm: Texture
  normal: Texture
  emissive?: Texture
}

type Sample = {
  color: number[]
  relief: number
  roughness: number
  metalness: number
  glow?: number
}


const mix = (a: number, b: number, t: number) => a + (b - a) * t
const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
const tint = (base: number[], color: number[], amount: number) => base.map((value, i) => mix(value, color[i], amount))

function hash(x: number, y: number) {
  let n = Math.imul(x + 29, 1597334677) ^ Math.imul(y + 13, 3812015801)
  n = Math.imul(n ^ (n >>> 16), 2246822519)
  return ((n ^ (n >>> 13)) >>> 0) / 4294967295
}

function noise(x: number, y: number) {
  const ix = Math.floor(x), iy = Math.floor(y)
  const u = smooth(0, 1, x - ix), v = smooth(0, 1, y - iy)
  return mix(mix(hash(ix, iy), hash(ix + 1, iy), u),
    mix(hash(ix, iy + 1), hash(ix + 1, iy + 1), u), v)
}

function patch(u: number, v: number, x: number, y: number, rx: number, ry: number) {
  return 1 - smooth(0.1, 1, Math.hypot((u - x) / rx, (v - y) / ry))
}

function texture(data: Uint8Array, width: number, height: number, color: boolean) {
  const map = new DataTexture(data, width, height, RGBAFormat)
  map.colorSpace = color ? SRGBColorSpace : NoColorSpace
  map.wrapS = map.wrapT = ClampToEdgeWrapping
  map.magFilter = LinearFilter
  map.minFilter = LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.needsUpdate = true
  return map
}

const byte = (n: number) => Math.round(Math.max(0, Math.min(255, n)))

function bake(width: number, height: number, sample: (u: number, v: number) => Sample, emissive = false): WeaponMaps {
  const count = width * height
  const relief = new Float64Array(count)
  const color = new Uint8Array(count * 4)
  const packed = new Uint8Array(count * 4)
  const normals = new Uint8Array(count * 4)
  const emission = emissive ? new Uint8Array(count * 4) : undefined
  for (let i = 0; i < count; i++) {
    const point = sample(i % width / (width - 1), Math.floor(i / width) / (height - 1))
    relief[i] = point.relief
    color.set([...point.color.map(byte), 255], i * 4)
    packed.set([255, byte(point.roughness * 255), byte(point.metalness * 255), 255], i * 4)
    if (emission) {
      const glow = byte((point.glow ?? 0) * 255)
      emission.set([glow, glow, glow, 255], i * 4)
    }
  }
  const at = (x: number, y: number) =>
    relief[Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))]
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const nx = at(x - 1, y) - at(x + 1, y)
      const ny = at(x, y - 1) - at(x, y + 1)
      const length = Math.hypot(nx, ny, 1)
      normals.set([byte(128 + 127 * nx / length), byte(128 + 127 * ny / length),
        byte(128 + 127 / length), 255], (y * width + x) * 4)
    }
  }
  return {
    base: texture(color, width, height, true),
    orm: texture(packed, width, height, false),
    normal: texture(normals, width, height, false),
    emissive: emission ? texture(emission, width, height, true) : undefined,
  }
}

export function steelMaps(chips: readonly { at: number }[]) {
  return bake(128, 1024, (u, v) => {
    const brush = noise(u * 164 + 2.2 * v, v * 38)
    const steel = noise(u * 18, v * 61)
    const speckle = noise(u * 73, v * 343)
    const scratch = smooth(0.83, 0.99, noise(u * 144 + 3.2 * v, v * 28)) * (0.3 + 0.7 * steel)
    const hamon = 0.762 + 0.019 * Math.sin(v * 47) + 0.01 * Math.sin(v * 123 + 0.3)
    const honed = smooth(hamon - 0.018, hamon + 0.032, u)
    const line = Math.exp(-((u - hamon) ** 2) / 0.00018)
    const abrasion = Math.max(
      patch(u, v, 0.19, 0.058, 0.14, 0.046) * 0.59,
      patch(u, v, 0.91, 0.282, 0.079, 0.025) * 0.47,
      ...chips.map(({ at }) => patch(u, v, 0.982, at, 0.12, 0.019)),
    )
    const rust = abrasion * smooth(0.44, 0.78, steel * 0.37 + speckle * 0.63)
    const sweep = 0.29 + 0.056 * Math.sin(v * 5 - 0.12) + 0.01 * Math.sin(v * 18)
    const trace = Math.max(
      smooth(0.124, 0.167, v) * (1 - smooth(0.37, 0.41, v)),
      smooth(0.423, 0.446, v) * (1 - smooth(0.493, 0.524, v)) * 0.63,
    )
    const engraving = trace * Math.exp(-((u - sweep) ** 2) / 0.00028)
    const glow = trace * Math.exp(-((u - sweep) ** 2) / 0.000075) * (1 - rust)
    const tip = smooth(0.920, 0.934, v + 0.017 * u)
    const spine = (1 - smooth(0.038, 0.29, u)) * (1 - 0.62 * tip)
    const polish = 24 * honed + 7 * line - 17 * spine
      + 5 * (brush - 0.5) + 6 * (steel - 0.5) + 4 * tip
    let color = [190 + polish, 192 + polish, 191 + polish]
    color = tint(color, [89, 117, 111], engraving * 0.46)
    color = tint(color, [97, 63, 47], rust)
    const finish = Math.max(.18, Math.min(.28,
      .255 - .047 * honed - .009 * tip + .013 * spine + .025 * (brush - .5) + .021 * line))
    return {
      color, glow,
      roughness: mix(finish, 0.65, rust),
      metalness: 1 - rust,
      relief: brush * 0.094 + speckle * 0.027 - scratch * 0.18 - engraving * 0.19
        + line * 0.025 - rust * (0.08 + 0.46 * speckle),
    }
  }, true)
}

export function lacquerMaps() {
  return bake(128, 512, (u, v) => {
    const grain = noise(u * 131 + 0.68 * Math.sin(v * 26), v * 22)
    const lacquer = noise(u * 16, v * 44)
    const rub = smooth(0.84, 0.98, noise(u * 141 - v * 4.6, v * 21))
    const pores = noise(u * 53 + 0.8 * Math.sin(v * 17), v * 73)
    const worn = Math.max(
      patch(u, v, 0.24, 0.112, 0.063, 0.092),
      patch(u, v, 0.72, 0.69, 0.043, 0.10),
      patch(u, v, 0.57, 0.96, 0.18, 0.056),
    ) * smooth(0.56, 0.86, grain * 0.54 + lacquer * 0.46)
    const luster = 7 * (grain - 0.5) + 7 * (lacquer - 0.5) + 4 * (pores - 0.5)
    return {
      color: tint([42 + luster, 39 + luster, 36 + luster], [105, 76, 55], worn),
      roughness: 0.389 + 0.088 * lacquer + worn * 0.24 + rub * 0.13,
      metalness: 0,
      relief: 0.075 * grain + 0.031 * pores + 0.048 * lacquer - 0.22 * worn - rub * 0.10,
    }
  })
}

export function wrapMaps() {
  return bake(128, 256, (u, v) => {
    const grain = noise(u * 56, v * 83)
    const cloth = noise(u * 9, v * 18)
    const warp = Math.sin(u * 147 + 0.31 * grain)
    const weft = Math.sin(v * 435 + 0.4 * grain)
    const fiber = 0.40 * (warp + weft) + 0.19 * warp * weft
    const sweat = Math.max(patch(u, v, 0.38, 0.08, 0.53, 0.35), 0.32 * grain)
    const stain = Math.max(
      patch(u, v, 0.81, 0.22, 0.27, 0.16),
      patch(u, v, 0.22, 0.88, 0.29, 0.13) * 0.81,
      patch(u, v, 0.94, 0.62, 0.13, 0.075) * 0.7,
    ) * smooth(0.26, 0.78, cloth * 0.72 + grain * 0.28)
    const worn = 9 * fiber + 18 * (grain - 0.5) + 13 * (cloth - 0.5)
    const aged = tint([151 + worn, 144 + worn, 128 + worn], [119, 99, 78], sweat * 0.59)
    return {
      color: tint(aged, [82, 55, 47], stain),
      roughness: 0.78 + 0.16 * grain + 0.06 * stain,
      metalness: 0,
      relief: 0.19 * fiber + 0.10 * grain - 0.095 * stain,
    }
  })
}
