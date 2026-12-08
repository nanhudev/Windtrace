import * as T from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import type { RuinMaterials } from './ruins'

const HALF = 140, SPACING = 2.5, CELLS = HALF * 2 / SPACING
const ROW = CELLS + 1
const STAIR_X = 2, STAIR_Z = -7, STAIR_HALF = 16, STAIR_RUN = 46
const STAIR_FOOT = 4.10, RISE = .22, TREAD = .83
const NOSING_DEPTH = .14, NOSING_DROP = .095
const summit = { x: 12, z: -108, y: 24, radius: 22.5, sides: 96 }
const clamp = (n: number) => Math.max(0, Math.min(1, n))
function smooth(a: number, b: number, x: number) {
  const f = clamp((x - a) / (b - a))
  return f * f * (3 - 2 * f)
}
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const stairStarts: number[] = []
for (let flight = 0; flight < 4; flight++) {
  const landing = (STAIR_RUN - TREAD * 44) / 3
  for (let riser = 0; riser < 11; riser++) stairStarts.push(flight * (11 * TREAD + landing) + riser * TREAD)
}

function riverX(z: number) {
  return 9 * Math.sin(z * .027 + .8) - 4.5
}
function southernShore(x: number) {
  return 79.5 + .085 * x + 2.5 * Math.sin(.045 * x)
}
function landform(x: number, z: number) {
  const bedX = x - riverX(z), side = Math.abs(bedX)
  const river = .31 * Math.sin(.067 * x + .033 * z) +
    .23 * Math.sin(.095 * z - .035 * x) - .27 * Math.cos(.036 * x - .023 * z)
  const south = z - southernShore(x)
  const levee = 5.7 * smooth(-7, 14, south) + 1.6 * smooth(16, 34, south)
  const stairDepth = STAIR_Z - z
  const terrace = STAIR_FOOT + 44 * RISE * clamp(stairDepth / STAIR_RUN) +
    9.86 * smooth(0, 35, stairDepth - STAIR_RUN)
  let h = lerp(river + levee, terrace, smooth(-30, -1, stairDepth))
  // Preserve the sight line through the piers. Only the outside of the meander
  // cuts steeply. The two old towpaths are the quieter, continuous gradients.
  const bank = smooth(34, 49, side) * 2.5 + smooth(57, 78, side) * 4.4
  const outer = smooth(70, 125, side) * (3.4 + 2.1 * Math.sin(z * .053 + .6) + 1.7 * Math.cos(x * .058 - z * .024))
  h += (bank + outer) * (1 - .72 * smooth(-15, 85, stairDepth))
  h += .52 * Math.sin(x * .071 + z * .031) * smooth(19, 45, Math.abs(x - STAIR_X))
  // The stone stair occupies its own foundation. The graded soil stays below
  // both the long landings and the first risers of each flight.
  h -= .58 * (1 - smooth(STAIR_HALF, STAIR_HALF + 3, Math.abs(x - STAIR_X))) *
    smooth(.8, 4.5, stairDepth) * (1 - smooth(STAIR_RUN - 1.7, STAIR_RUN + .7, stairDepth))
  const radial = Math.hypot(x - summit.x, z - summit.z)
  h = lerp(summit.y - .14, h, smooth(22, 35, radial))
  return h
}

// This same two-triangle lattice drives visible stone/silt, Rapier and height
// queries. In particular, a shadow foot placed at ashHeight lands on a triangle.
const field = new Float32Array(ROW * ROW)
for (let j = 0; j < ROW; j++) for (let i = 0; i < ROW; i++) {
  field[j * ROW + i] = landform(i * SPACING - HALF, j * SPACING - HALF)
}
function groundHeight(x: number, z: number) {
  const u = clamp((x + HALF) / (2 * HALF)) * CELLS, v = clamp((z + HALF) / (2 * HALF)) * CELLS
  const i = Math.min(CELLS - 1, Math.floor(u)), j = Math.min(CELLS - 1, Math.floor(v))
  const fx = u - i, fz = v - j, k = j * ROW + i
  if (fx + fz <= 1) return field[k] + (field[k + 1] - field[k]) * fx + (field[k + ROW] - field[k]) * fz
  const b = field[k + ROW + 1]
  return b + (field[k + ROW] - b) * (1 - fx) + (field[k + 1] - b) * (1 - fz)
}

function stairIndex(depth: number) {
  let lo = 0, hi = stairStarts.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (stairStarts[mid] <= depth + 1e-7) lo = mid + 1
    else hi = mid
  }
  return lo - 1
}
// Four local failures in the wing courses break the edge of the staircase
// into a section through its foundation. The whole middle processional route
// is untouched. These limits also trim the Rapier hulls and height queries.
const stairBounds = stairStarts.map((_, step) => {
  const loss = (centre: number, width: number, depth: number) =>
    Math.max(0, 1 - Math.abs(step - centre) / width) * depth
  return {
    left: STAIR_X - STAIR_HALF + loss(7, 4, 1.5) + loss(27, 2, .82) + loss(38, 3, 1.15),
    right: STAIR_X + STAIR_HALF - loss(15, 4, 1.1) - loss(33, 3, 1.44),
  }
})

function summitContains(x: number, z: number) {
  const dx = x - summit.x, dz = z - summit.z, halfAngle = Math.PI / summit.sides
  const angle = Math.atan2(dz, dx) + 2 * Math.PI
  const offset = angle % (2 * halfAngle) - halfAngle
  return Math.hypot(dx, dz) <= summit.radius * Math.cos(halfAngle) / Math.cos(offset)
}

export function ashHeight(x: number, z: number) {
  if (summitContains(x, z)) return summit.y
  const depth = STAIR_Z - z
  if (Math.abs(x - STAIR_X) <= STAIR_HALF && depth >= 0 && depth <= STAIR_RUN) {
    const step = stairIndex(depth), inset = depth - stairStarts[step]
    const { left, right } = stairBounds[step]
    if (x >= left && x <= right) return STAIR_FOOT + (step + 1) * RISE - NOSING_DROP * (1 - clamp(inset / NOSING_DEPTH))
  }
  return groundHeight(x, z)
}

type Point = readonly [x: number, y: number, z: number]
class StoneFaces {
  position: number[] = []
  color: number[] = []
  index: number[] = []
  face(points: readonly Point[], tints: readonly number[]) {
    const first = this.position.length / 3
    points.forEach((p, i) => {
      this.position.push(...p)
      const c = tints[i]
      this.color.push(c, c, c)
    })
    for (let i = 1; i < points.length - 1; i++) this.index.push(first, first + i, first + i + 1)
  }
  geometry() {
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(this.position, 3))
    geo.setAttribute('color', new T.Float32BufferAttribute(this.color, 3))
    geo.setIndex(this.index)
    geo.computeVertexNormals()
    return geo
  }
}

function groundGeometry() {
  const xyz = new Float32Array(field.length * 3), rgb = new Float32Array(xyz.length)
  const index = new Uint32Array(CELLS * CELLS * 6)
  for (let j = 0; j < ROW; j++) for (let i = 0; i < ROW; i++) {
    const k = j * ROW + i, x = i * SPACING - HALF, z = j * SPACING - HALF
    const offChannel = x - riverX(z), silt = Math.cos(offChannel * .110 + Math.sin(z * .073))
    const shore = z - southernShore(x), shoreFace = smooth(-6, 0, shore) * (1 - smooth(6, 14, shore))
    const valley = smooth(3, 26, z) * (1 - smooth(78, 96, z))
    const light = .88 + .065 * Math.sin(.055 * x - .026 * z) +
      valley * (.09 * silt - .055 * Math.cos(.14 * z + .041 * x)) - .135 * shoreFace
    const city = smooth(12, -10, z)
    xyz.set([x, field[k], z], k * 3)
    rgb.set([light * (1 + .016 * valley), light * (1 + .015 * city), light * (1 + .025 * city)], k * 3)
    if (i < CELLS && j < CELLS) {
      index.set([k, k + ROW, k + 1, k + 1, k + ROW, k + ROW + 1], (j * CELLS + i) * 6)
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.BufferAttribute(xyz, 3))
  geo.setAttribute('color', new T.BufferAttribute(rgb, 3))
  geo.setIndex(new T.BufferAttribute(index, 1))
  geo.computeVertexNormals()
  return { geo, xyz, index }
}

function carvedStair(physics: RAPIER.World, body: RAPIER.RigidBody) {
  const faces = new StoneFaces()
  for (let i = 0; i < stairStarts.length; i++) {
    const { left, right } = stairBounds[i]
    const y = STAIR_FOOT + (i + 1) * RISE
    const front = STAIR_Z - stairStarts[i], back = STAIR_Z - (stairStarts[i + 1] ?? STAIR_RUN)
    const riseBase = y - RISE
    const tint = .87 + .048 * Math.sin(i * .44)
    // Long staggered blocks, a hairline engraved joint, and a small cut to the
    // arris. The foot of a cast silhouette wraps over this bevel into the rise.
    const stops = [left]
    for (let x = left + 2.4 + ((i * 2.47) % 4); x < right - 1; x += 5.30 + .9 * Math.sin(x * .64 + i)) stops.push(x)
    stops.push(right)
    for (let k = 1; k < stops.length; k++) {
      const a = stops[k - 1], b = stops[k]
      const t = tint + .069 * Math.sin(i * 1.56 + k * 3.2)
      const bevel = NOSING_DEPTH
      const top = (x0: number, x1: number, c0: number, c1: number) =>
        faces.face([[x0,y,front-bevel],[x1,y,front-bevel],[x1,y,back],[x0,y,back]], [c0,c1,c1,c0])
      top(a, a + .028, t * .74, t)
      top(a + .028, b - .028, t, t)
      top(b - .028, b, t, t * .74)
      faces.face([[a,y-NOSING_DROP,front],[b,y-NOSING_DROP,front],[b,y,front-bevel],[a,y,front-bevel]],
        [t*.93,t*.93,t*1.02,t*1.02])
      faces.face([[a,riseBase,front],[b,riseBase,front],[b,y-NOSING_DROP,front],[a,y-NOSING_DROP,front]],
        [t*.70,t*.70,t*.91,t*.91])
    }
    const bottom = riseBase - 1.4
    faces.face([[left,bottom,front],[left,y,front],[left,y,back],[left,bottom,back]], [.65,.82,.83,.65])
    faces.face([[right,bottom,back],[right,y,back],[right,y,front],[right,bottom,front]], [.65,.84,.83,.65])
    const vertices = new Float32Array([left, right].flatMap(x =>
      [x, bottom, front, x, y - NOSING_DROP, front, x, y, front - NOSING_DEPTH, x, y, back, x, bottom, back]))
    const hull = RAPIER.ColliderDesc.convexHull(vertices)!
    physics.createCollider(hull, body)
  }
  return faces.geometry()
}

function summitStone() {
  const faces = new StoneFaces(), { radius, sides, x, z, y } = summit
  const radii = [0, 5.8, 13.8, radius], step = 2 * Math.PI / sides
  const pos = (r: number, a: number, level = y): Point => [x + r * Math.cos(a), level, z + r * Math.sin(a)]
  const patina = (a: number, r: number) => {
    // Uneven, nearly erased rays cut into the whitened surface. They lose all
    // definition at the centre. No emissive material or circular ring.
    const blade = Math.max(0, Math.cos(a * 13 + 1.2 * Math.sin(a * 3) + .34 * Math.sin(a * 5))) ** 9
    return .95 + .043 * blade * smooth(1.5, 18, r) + .012 * Math.sin(a * 3 - .9) * smooth(1, 18, r)
  }
  for (let i = 0; i < sides; i++) {
    const a = i * step, b = (i + 1) * step
    faces.face([pos(0, 0), pos(radii[1], b), pos(radii[1], a)],
      [.95, patina(b, radii[1]), patina(a, radii[1])])
    for (let j = 1; j < radii.length - 1; j++) {
      const r = radii[j], s = radii[j + 1]
      faces.face([pos(r,a),pos(r,b),pos(s,b),pos(s,a)], [patina(a,r),patina(b,r),patina(b,s),patina(a,s)])
    }
    faces.face([pos(radius,a,y - .46),pos(radius,a),pos(radius,b),pos(radius,b,y - .46)], [.68,.87,.87,.68])
  }
  return faces.geometry()
}

export function buildTerrain(root: T.Group, physics: RAPIER.World, materials: RuinMaterials, groundMaterial: T.Material = materials.stone) {
  const group = new T.Group()
  group.name = '旧堤、河床、石阶与白寂台'
  root.add(group)
  const body = physics.createRigidBody(RAPIER.RigidBodyDesc.fixed())
  const mesh = (geo: T.BufferGeometry, mat: T.Material, name: string, casts: boolean) => {
    const obj = new T.Mesh(geo, mat)
    obj.name = name
    obj.receiveShadow = true
    obj.castShadow = casts
    group.add(obj)
  }
  const ground = groundGeometry()
  mesh(ground.geo, groundMaterial, '旧河道', false)
  physics.createCollider(RAPIER.ColliderDesc.trimesh(ground.xyz, ground.index, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES), body)
  mesh(carvedStair(physics, body), materials.limestone, '旧町 · 四段留影阶', true)
  const disk = summitStone()
  mesh(disk, materials.limestone, '白寂台', true)
  physics.createCollider(RAPIER.ColliderDesc.trimesh(disk.getAttribute('position').array as Float32Array,
    Uint32Array.from(disk.index!.array), RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES), body)
  for (const side of [-1, 1]) {
    physics.createCollider(RAPIER.ColliderDesc.cuboid(.5, 70, HALF + 1).setTranslation(side * (HALF + .5), 20, 0), body)
    physics.createCollider(RAPIER.ColliderDesc.cuboid(HALF + 1, 70, .5).setTranslation(0, 20, side * (HALF + .5)), body)
  }
  return {
    dispose() {
      group.children.forEach(child => (child as T.Mesh).geometry.dispose())
      group.removeFromParent()
      if (body.isValid()) physics.removeRigidBody(body)
    },
  }
}
