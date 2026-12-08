import { TUNE, clamp } from '../core/config'

export const meadowSpawn = { x: 0, z: 72 } as const
export const towerSite = { x: 23, z: -122, crown: 20 } as const
export const northOverlook = { x: 12, z: -129 } as const

// Centers are also the encounter anchors. The outer radius feathers each
// fighting floor into its valley, terrace or stretch of road.
export const meadowStations = [
  { center: [-6, 18],   floor: 3.1,  clear: 9,  outer: 19 },
  { center: [-53, -31], floor: 3.4,  clear: 9,  outer: 22 },
  { center: [51, -43],  floor: 13.1, clear: 11, outer: 23 },
  { center: [3, -51],   floor: 8.0,  clear: 10, outer: 21, roadAscent: 0 },
  { center: [-64, -67], floor: 5.8,  clear: 10, outer: 22 },
  { center: [12, -114], floor: 21.0, clear: 17, outer: 29, roadAscent: 13 },
] as const

const ease = (from: number, to: number, value: number) => {
  const t = clamp((value - from) / (to - from), 0, 1)
  return t*t*(3-2*t)
}
const cornerStart = 108
function rimDistance(x: number, z: number) {
  const ax = Math.abs(x), az = Math.abs(z)
  return Math.min(Math.max(ax, az), cornerStart)
    + Math.hypot(Math.max(0, ax-cornerStart), Math.max(0, az-cornerStart))
}
export function boundaryWind(x: number, z: number) {
  return ease(129.5, 138, rimDistance(x, z))
}
// Gradient of the rounded rim at points in the return wind. This keeps
// tangent travel possible and prevents diagonal input from sliding out.
export function boundaryNormal(x: number, z: number, out: { x: number; z: number }) {
  const dx = Math.sign(x)*Math.max(0, Math.abs(x)-cornerStart)
  const dz = Math.sign(z)*Math.max(0, Math.abs(z)-cornerStart)
  const length = Math.hypot(dx, dz) || 1
  out.x = dx/length
  out.z = dz/length
}

const bends = [
  [-136, 12], [-114, 12], [-89, 16], [-66, 7], [-51, 3], [-40, 1],
  [-20, -12], [0, -15], [18, -6], [38, 5], [57, 4], [72, 0], [93, -3],
] as const

// Precompute one Hermite polynomial per reach. Terrain baking, grass streaming
// and foot placement all sample this centerline.
const reaches = bends.slice(0,-1).map(([za, xa], i) => {
  const [zb, xb] = bends[i+1]
  const [zp, xp] = bends[Math.max(0,i-1)]
  const [zn, xn] = bends[Math.min(bends.length-1,i+2)]
  const span = zb-za
  const m0 = span*(xb-xp)/(zb-zp), m1 = span*(xn-xa)/(zn-za)
  return { za, zb, inv: 1/span, a: 2*(xa-xb)+m0+m1, b: 3*(xb-xa)-2*m0-m1, c: m0, d: xa }
})
export function roadCenter(z: number) {
  if (z <= bends[0][0]) return bends[0][1]
  let lo = 0, hi = reaches.length - 1
  while (lo < hi) {
    const mid = (lo+hi) >>> 1
    if (z > reaches[mid].zb) lo = mid+1
    else hi = mid
  }
  const reach = reaches[lo], t = Math.min(1,(z-reach.za)*reach.inv)
  return ((reach.a*t+reach.b)*t+reach.c)*t+reach.d
}
export function track(x: number, z: number) {
  return Math.abs(x - roadCenter(z))
}

function rise(x: number, z: number, cx: number, cz: number, rx: number, rz: number) {
  const u = (x-cx)/rx, v = (z-cz)/rz
  const t = Math.max(0,1-u*u-v*v)
  return t*t*(3-2*t)
}

// A constant-grade climb with a short eased approach and crest.
function northernAscent(z: number) {
  const t = clamp((-z-61)/37, 0, 1)
  const blend = .12
  if (t < blend) return 13*t*t/(2*blend*(1-blend))
  if (t > 1-blend) return 13*(1-(1-t)**2/(2*blend*(1-blend)))
  return 13*(t-blend/2)/(1-blend)
}

export function height(x: number, z: number) {
  // A sunward saddle overlooks a shallow basin. The northern land rises in
  // two long grades so the growing tower remains visible above the arcades.
  const ascent = northernAscent(z)
  const shelf = 1 - .72*ease(19,98,Math.abs(x-12))
  const grade = 2.7 + 5.4*ease(29,-41,z) + ascent*shelf
  const shoulder = 8.6*rise(x,z,-3,79,55,49)
  const wings = -4.7*rise(x,z,-56,-49,54,48) + 5.6*rise(x,z,51,-43,49,38)
    + 4.5*rise(x,z,-99,18,37,55) + 5.2*rise(x,z,92,20,50,47)
  const folds = 1.6*Math.sin(.041*x+.029*z) + 1.15*Math.cos(.048*z-.021*x)
    + .62*Math.sin(.071*x-.035*z)
  let h = grade + shoulder + wings + folds*(.08+.92*ease(4,29,track(x,z)))*(1-.82*ease(-63,-98,z))

  for (const station of meadowStations) {
    const {center: [cx,cz], floor, clear, outer} = station
    if (Math.abs(x-cx) >= outer || Math.abs(z-cz) >= outer) continue
    const r2 = (x-cx)**2 + (z-cz)**2
    if (r2 >= outer*outer) continue
    // Preserve the road grade through the outer shoulders of both northern
    // stations. Blending to a constant summit height here creates a second lip.
    const gradeOffset = 'roadAscent' in station ? ascent-station.roadAscent : 0
    const level = floor + .013*(x-cx) - .016*(z-cz) + gradeOffset
    h = level + (h-level)*ease(clear,outer,Math.sqrt(r2))
  }
  const shore = rimDistance(x,z)
  if (shore <= 132) return h
  // Across the northern lip the ground falls away, opening the sightline
  // between the summit and the mountain ranges. The same surface feeds the skirt.
  const basin = -8 + 2.2*Math.cos(.039*x+.024*z) + 2.8*Math.sin(.032*z-.012*x)
  return h + (basin-h)*ease(132,165,shore)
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
