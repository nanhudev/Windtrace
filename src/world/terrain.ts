import { TUNE, clamp } from '../core/config'
import { archSites, campSites, overlookSite, spawnSite, towerSite } from './chapter'
export { spawnSite as meadowSpawn, overlookSite as northOverlook, towerSite } from './chapter'

const ease = (from: number, to: number, value: number) => {
  const t = clamp((value - from) / (to - from), 0, 1)
  return t * t * (3 - 2 * t)
}

// A rounded-square watershed gives both wings room to breathe without ever
// exposing the square edge of the collision mesh.
function rimDistance(x: number, z: number) {
  const angle = Math.atan2(z, x)
  const xx = x * x, zz = z * z
  const radius = Math.sqrt(Math.sqrt(xx * xx + zz * zz))
  return radius - (137 + 1.7 * Math.sin(3 * angle + .4) + 1.1 * Math.cos(5 * angle))
}

export function boundaryWind(x: number, z: number) {
  return ease(-7, 2, rimDistance(x, z))
}

export function boundaryNormal(x: number, z: number, out: { x: number; z: number }) {
  const nx = rimDistance(x + .25, z) - rimDistance(x - .25, z)
  const nz = rimDistance(x, z + .25) - rimDistance(x, z - .25)
  const len = Math.hypot(nx, nz) || 1
  out.x = nx / len
  out.z = nz / len
}

function hill(x: number, z: number, cx: number, cz: number, rx: number, rz: number) {
  const u = (x - cx) / rx, v = (z - cz) / rz
  return Math.exp(-(u * u + v * v))
}

// A long graded ramp with rounded feet and crest. Most of its length has a
// constant pitch; the gate court interrupts the climb for the third encounter.
function grade(from: number, to: number, v: number) {
  const t = clamp((v - from) / (to - from), 0, 1)
  const shoulder = .13
  if (t < shoulder) return t * t / (2 * shoulder * (1 - shoulder))
  if (t > 1 - shoulder) return 1 - (1 - t) ** 2 / (2 * shoulder * (1 - shoulder))
  return (t - shoulder / 2) / (1 - shoulder)
}

function relief(x: number, z: number) {
  const undulation = 1.25 * Math.sin(z * .055 + x * .026) +
    .92 * Math.cos(x * .063 - z * .026) + .34 * Math.sin(z * .105 - x * .048)
  const returnPass = 10.4 * hill(x, z, -4, 79, 43, 32)
  const westernGlen = 4.7 * hill(x, z, -51, -39, 31, 45)
  const eastShelf = 10.2 * hill(x, z, 49, -40, 32, 43)
  const uplands = 5.3 * hill(x, z, -94, 29, 36, 35) +
    6.7 * hill(x, z, 93, 22, 36, 42) + 8.5 * hill(x, z, -94, -87, 34, 29)
  // The long northern ascent becomes a single shoulder of the escarpment.
  const crownAcross = (x - 15) / 68
  const north = (7.3 * grade(13, 46, -z) + 10.6 * grade(62, 98, -z)) *
    (.34 + .66 * Math.exp(-crownAcross * crownAcross)) + 2.6 * hill(x, z, towerSite.x, towerSite.z - 2, 27, 11)
  return undulation * (.52 + .48 * ease(12, 42, Math.abs(x - 5))) + returnPass - westernGlen + eastShelf + uplands + north
}

// Basins remain level across a full dodge and the first enemy patrol loop.
// Their shoulders blend back into the hillside well outside the fighting space.
const terraces = [
  ...campSites.map((site, i) => ({ ...site, inner: i === 5 ? 10 : 6.4, outer: i === 5 ? 18 : 15 })),
  { ...towerSite, inner: 4, outer: 8 },
  { x: 0, z: 5, inner: 5.1, outer: 9 },
].map(p => ({ ...p, floor: relief(p.x, p.z) }))

export function height(x: number, z: number) {
  let y = relief(x, z)
  for (const p of terraces) {
    const dx = x - p.x, dz = z - p.z, rr = dx * dx + dz * dz
    if (rr >= p.outer * p.outer) continue
    const blend = ease(p.inner, p.outer, Math.sqrt(rr))
    y = p.floor + (y - p.floor) * blend
  }
  const edge = rimDistance(x, z)
  if (edge < -9) return y
  // Leave the north lookout exposed above a concave, below-grade valley.
  // Other edges turn up into a low, weathered shoulder before the land falls away.
  const northLip = ease(106, 133, -z) * (1 - ease(30, 88, Math.abs(x - overlookSite.x)))
  const bank = ease(-9, 6, edge) * (1 - ease(6, 28, edge)) * (1 - northLip)
  const basin = ease(1, 33, edge)
  const folds = 2 * Math.cos(x * .046 + z * .031) + 1.8 * Math.sin(z * .065 - x * .031)
  return y * (1 - basin) + bank * (3.8 + .5 * folds) + basin * (-10 + folds)
}

const bends = [
  [overlookSite.z, overlookSite.x], [-118, 10], [campSites[5].z, campSites[5].x],
  [-87, 14], ...[...archSites].reverse().map(p => [p.z, p.x]), [-26, -3.8], [-2, 7.1],
  [campSites[0].z, campSites[0].x], [47, -8.6], [spawnSite.z, spawnSite.x], [92, 6],
]
export function roadCenter(z: number) {
  const i = bends.findIndex(([at]) => at > z)
  if (i < 0) return bends[bends.length - 1][1]
  if (i === 0) return bends[0][1]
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
let gridHeights: Float32Array | undefined
function playableSamples() {
  if (gridHeights) return gridHeights
  const { extent, segments } = TUNE.map
  const stride = segments + 1, cell = 2 * extent / segments
  gridHeights = new Float32Array(stride * stride)
  for (let j = 0; j <= segments; j++)
    for (let i = 0; i <= segments; i++)
      gridHeights[j * stride + i] = height(-extent + i * cell, -extent + j * cell)
  return gridHeights
}

// Linear interpolation on the very same diagonal as the Rapier trimesh.
// Grass at the far edge of a cell stays planted even on the steep valley rim.
export function groundSurface(x: number, z: number) {
  const { extent, segments } = TUNE.map
  if (Math.max(Math.abs(x), Math.abs(z)) > extent) return height(x, z)
  const cell = 2 * extent / segments, stride = segments + 1
  const gx = (x + extent) / cell, gz = (z + extent) / cell
  const i = Math.min(segments - 1, Math.floor(gx)), j = Math.min(segments - 1, Math.floor(gz))
  const u = gx - i, v = gz - j, k = j * stride + i
  const h = playableSamples(), b = h[k + 1], c = h[k + stride]
  if (u + v <= 1) return (1 - u - v) * h[k] + u * b + v * c
  return (1 - v) * b + (1 - u) * c + (u + v - 1) * h[k + stride + 1]
}

export function groundGrid() {
  const n = TUNE.map.segments,
    e = TUNE.map.extent,
    p = new Float32Array((n + 1) * (n + 1) * 3),
    ix = new Uint32Array(n * n * 6),
    heights = playableSamples()
  for (let j = 0; j <= n; j++)
    for (let i = 0; i <= n; i++) {
      let k = j * (n + 1) + i,
        x = -e + (2 * e * i) / n,
        z = -e + (2 * e * j) / n
      p.set([x, heights[k], z], k * 3)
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
