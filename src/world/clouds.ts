import { DataTexture, LinearFilter, RedFormat, RepeatWrapping, Vector2 } from 'three'
import { clamp } from '../core/config'

const size = 128
const span = 246
const speed = 1.24
const shadeLoss = .28
export const meadowWind = new Vector2(.24, -.97).normalize()
const data = new Uint8Array(size * size)

const smooth = (u: number) => u * u * (3 - 2 * u)
const fract = (u: number) => u - Math.floor(u)
const wrap = (n: number, period: number) => ((n % period) + period) % period
const mix = (a: number, b: number, t: number) => a + (b - a) * t

function cloudNoise(u: number, v: number, period: number, seed: number) {
  const x = u * period, y = v * period
  const i = Math.floor(x), j = Math.floor(y)
  const hash = (a: number, b: number) =>
    fract(Math.sin(wrap(a, period) * 147.51 + wrap(b, period) * 63.17 + seed) * 43758.5453)
  const s = smooth(fract(x)), t = smooth(fract(y))
  return mix(mix(hash(i, j), hash(i + 1, j), s), mix(hash(i, j + 1), hash(i + 1, j + 1), s), t)
}

for (let y = 0; y < size; y++)
  for (let x = 0; x < size; x++) {
    const u = (x + .5) / size, v = (y + .5) / size
    const a = u + (cloudNoise(u, v, 3, 12) - .5) * .19
    const b = v + (cloudNoise(u, v, 3, 27) - .5) * .16
    const cover = cloudNoise(a, b, 5, 2) * .77 + cloudNoise(a, b, 9, 17) * .23
    data[y * size + x] = Math.round(cover * 255)
  }

const mask = new DataTexture(data, size, size, RedFormat)
mask.wrapS = mask.wrapT = RepeatWrapping
mask.minFilter = mask.magFilter = LinearFilter
mask.needsUpdate = true

export const cloudUniforms = {
  cloudMask: { value: mask },
  cloudShadows: { value: true },
  cloudTravel: { value: new Vector2() },
}
export function moveClouds(time: number) {
  cloudUniforms.cloudTravel.value.copy(meadowWind).multiplyScalar((time * speed) / span)
}

// CPU particles sample the same light field as the surfaces they pass over.
export function cloudSun(x: number, z: number) {
  if (!cloudUniforms.cloudShadows.value) return 1
  const travel = cloudUniforms.cloudTravel.value
  const u = (x / span - travel.x) * size - .5
  const v = (z / span - travel.y) * size - .5
  const i = Math.floor(u), j = Math.floor(v)
  const at = (x: number, y: number) => data[wrap(y, size) * size + wrap(x, size)] / 255
  const cover = mix(mix(at(i, j), at(i + 1, j), fract(u)),
    mix(at(i, j + 1), at(i + 1, j + 1), fract(u)), fract(v))
  return 1 - shadeLoss * smooth(clamp((cover - .39) / .30, 0, 1))
}

// Both the distant painted meadow and the near blade tips lean into the same travelling front.
export const meadowClock = { value: 0 }
export const windCrestGLSL = `
uniform float meadowTime;
uniform vec2 meadowAxis;
float meadowCrest(vec2 p) {
  float wave = dot(p, meadowAxis) * .162 - meadowTime * 1.07;
  float across = dot(p, vec2(-meadowAxis.y, meadowAxis.x));
  return pow(.5 + .5 * cos(wave + .83 * sin(across * .072)), 2.65);
}
`

export const cloudShader = `
uniform sampler2D cloudMask;
uniform vec2 cloudTravel;
uniform bool cloudShadows;
float cloudCover(vec2 ground) {
  return texture2D(cloudMask, ground / ${span.toFixed(1)} - cloudTravel).r;
}
float cloudLight(vec2 ground) {
  if (!cloudShadows) return 1.;
  return 1. - ${shadeLoss.toFixed(2)} * smoothstep(.39,.69,cloudCover(ground));
}
`
