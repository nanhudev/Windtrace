import { TUNE, clamp } from '../core/config'
export const towerSite = { x: 20.8, z: -47.5, crown: 11 }

const ease = (from: number, to: number, value: number) => {
  const t = clamp((value - from) / (to - from), 0, 1)
  return t*t*(3-2*t)
}
function rim(angle: number) {
  return 82 + 3.7*Math.sin(angle*3+.67) + 3.1*Math.cos(angle*5-.91)
}
export function boundaryWind(x: number,z: number) {
  const shore = rim(Math.atan2(z,x))
  return ease(shore-9,shore+1,Math.hypot(x,z))
}

export function height(x: number, z: number) {
  const base =
    0.48 * Math.sin(x * 0.073 + z * 0.024) +
    0.52 * Math.cos(z * 0.097 - x * 0.018) +
    0.24 * Math.sin(x * 0.16 - z * 0.054)
  const mound = (cx: number, cz: number, h: number, rx: number, rz: number) =>
    h * Math.exp(-((x - cx) ** 2 / rx ** 2 + (z - cz) ** 2 / rz ** 2))
  const radius = Math.hypot(x,z)
  const a = Math.atan2(z,x), shoulder = rim(a)
  const slope = ease(shoulder-13,shoulder+6,radius) * (1-ease(shoulder+5,shoulder+40,radius))
  const hollow = ease(shoulder+13,shoulder+52,radius)
  const basin = -hollow * (7.2 + 3.4*Math.cos(a*4+.32) ** 2)
  const folds = hollow * (1-ease(150,265,radius)) *
    (2.4*Math.sin(x*.108+z*.039)*Math.cos(z*.092-x*.063))
  return (
    base +
    mound(-28, -20, 4, 17, 18) +
    mound(27, -38, 6.4, 19, 20) +
    mound(-4, -60, 4, 25, 14) +
    mound(36, 12, 2.8, 15, 10) +
    mound(-36, 20, 2.7, 22, 19) +
    mound(-36, -29, 2.6, 10, 6) +
    mound(41, -48, 2.9, 12, 6.3) +
    slope * (7.7 + 2.8*Math.sin(a*8 + radius*.074)) + basin + folds
  )
}
const bends = [
  [-69, 31], [-52, 24], [-43, 19], [-34, 15], [-27, 12.04],
  [-19, 5.2], [-10, 0.7], [2, -0.25], [12, 1.1], [25, 4.5],
] as const
export function roadCenter(z: number) {
  const i = bends.findIndex(([at]) => at > z)
  if (i < 0) return bends[bends.length - 1][1] + (z - 25) * 0.12
  if (i === 0) return bends[0][1] + (z + 69) * -0.28
  const [za, xa] = bends[i - 1], [zb, xb] = bends[i]
  const [zp, xp] = bends[Math.max(0, i - 2)]
  const [zn, xn] = bends[Math.min(bends.length - 1, i + 1)]
  const d = zb - za, t = (z - za) / d, u = t * t
  return xa * (2 * u * t - 3 * u + 1) + xb * (-2 * u * t + 3 * u) +
    (u * t - 2 * u + t) * d * (xb - xp) / (zb - zp) +
    (u * t - u) * d * (xn - xa) / (zn - za)
}
export function track(x: number, z: number) {
  return Math.abs(x - roadCenter(z))
}
export type GroundContact = { x: number; z: number; radius: number; strength: number }
export function groundGrid() {
  const n = TUNE.map.segments,
    e = TUNE.map.extent,
    p = new Float32Array((n + 1) * (n + 1) * 3),
    ix = new Uint32Array(n * n * 6)
  for (let j = 0; j <= n; j++)
    for (let i = 0; i <= n; i++) {
      let k = j * (n + 1) + i,
        x = -e + (2 * e * i) / n,
        z = -e + (2 * e * j) / n
      p.set([x, height(x, z), z], k * 3)
      if (i < n && j < n)
        ix.set(
          [k, k + n + 1, k + 1, k + 1, k + n + 1, k + n + 2],
          (j * n + i) * 6,
        )
    }
  return { p, ix }
}

// The skirt shares indices with the playable mesh on all four sides. Normals
// are computed once across both areas, so the old terrain outline has no seam.
export function vistaGrid() {
  const inner = groundGrid()
  const n = TUNE.map.segments, stride = n + 1
  const outline: number[] = []
  for (let i = 0; i < n; i++) outline.push(i)
  for (let i = 0; i < n; i++) outline.push(i*stride + n)
  for (let i = n; i > 0; i--) outline.push(n*stride + i)
  for (let i = n; i > 0; i--) outline.push(i*stride)
  const steps = [2,6,12,23,39,63,104,179,292,345]
  const p = new Float32Array(inner.p.length + steps.length*outline.length*3)
  const ix = new Uint32Array(inner.ix.length + steps.length*outline.length*6)
  p.set(inner.p); ix.set(inner.ix)
  let vertex = inner.p.length/3, face = inner.ix.length
  let previous = outline
  for (const step of steps) {
    const ring: number[] = []
    for (const i of outline) {
      const x = inner.p[i*3], z = inner.p[i*3+2], radius = Math.hypot(x,z)
      const s = 1 + step/radius
      p.set([x*s,height(x*s,z*s),z*s],vertex*3)
      ring.push(vertex++)
    }
    for (let i = 0; i < ring.length; i++) {
      const j = (i+1)%ring.length
      ix.set([previous[i],previous[j],ring[i],previous[j],ring[j],ring[i]],face)
      face += 6
    }
    previous = ring
  }
  return {p,ix}
}
