function hash(x: number, y: number, seed: number) {
  let n = Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca77) ^ seed
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d)
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b)
  return (n ^ (n >>> 16)) >>> 0
}

export type Noise2D = (x: number, y: number, seed?: number) => number

const unit = (bits: number) => bits / 0x100000000
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10)
const mix = (a: number, b: number, t: number) => a + (b - a) * t

export function valueNoise(x: number, y: number, seed = 0) {
  const ix = Math.floor(x), iy = Math.floor(y)
  const u = fade(x - ix), v = fade(y - iy)
  const bottom = mix(unit(hash(ix, iy, seed)), unit(hash(ix + 1, iy, seed)), u)
  const top = mix(unit(hash(ix, iy + 1, seed)), unit(hash(ix + 1, iy + 1, seed)), u)
  return mix(bottom, top, v) * 2 - 1
}

const skew = (Math.sqrt(3) - 1) / 2
const unskew = (3 - Math.sqrt(3)) / 6
const gx = [1, -1, 1, -1, 1, -1, 0, 0]
const gy = [1, 1, -1, -1, 0, 0, 1, -1]

function corner(i: number, j: number, dx: number, dy: number, seed: number) {
  const falloff = .5 - dx * dx - dy * dy
  if (falloff <= 0) return 0
  const gradient = hash(i, j, seed) & 7
  return falloff ** 4 * (gx[gradient] * dx + gy[gradient] * dy)
}

export function simplexNoise(x: number, y: number, seed = 0) {
  const s = (x + y) * skew
  const i = Math.floor(x + s), j = Math.floor(y + s)
  const t = (i + j) * unskew
  const dx = x - i + t, dy = y - j + t
  const stepX = dx > dy ? 1 : 0, stepY = 1 - stepX
  return 70 * (corner(i, j, dx, dy, seed)
    + corner(i + stepX, j + stepY, dx - stepX + unskew, dy - stepY + unskew, seed)
    + corner(i + 1, j + 1, dx - 1 + 2 * unskew, dy - 1 + 2 * unskew, seed))
}

export function worleyNoise(x: number, y: number, seed = 0) {
  const i = Math.floor(x), j = Math.floor(y)
  let closest = Infinity
  for (let row = j - 2; row <= j + 2; row++) {
    for (let col = i - 2; col <= i + 2; col++) {
      const dx = col + unit(hash(col, row, seed)) - x
      const dy = row + unit(hash(col, row, seed ^ 0x9e3779b1)) - y
      closest = Math.min(closest, dx * dx + dy * dy)
    }
  }
  return Math.sqrt(closest)
}

export function ridgedFbm(x: number, y: number, seed = 0, octaves = 4, noise: Noise2D = simplexNoise) {
  let result = 0, magnitude = 0, amplitude = 1
  for (let octave = 0; octave < octaves; octave++) {
    const ridge = Math.max(0, 1 - Math.abs(noise(x, y, seed + octave)))
    result += ridge * ridge * amplitude
    magnitude += amplitude
    x *= 2
    y *= 2
    amplitude *= .5
  }
  return magnitude ? result / magnitude : 0
}
