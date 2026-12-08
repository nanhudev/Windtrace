import * as T from 'three'
import { daylight } from '../render/daylight'

export type Sweep = {
  a0: T.Vector3
  b0: T.Vector3
  a1: T.Vector3
  b1: T.Vector3
}
export type ContactPlane = {
  point: T.Vector3
  normal: T.Vector3
  direction: T.Vector3
}
type Vertex = { p: T.Vector3; n: T.Vector3; uv: T.Vector2; c: T.Color }
type Stream = { p: number[]; n: number[]; uv: number[]; c: number[] }
type Half = { materials: Map<T.Material, Stream>; hulls: Map<string, number[]> }
type Section = { halves: [Half, Half]; edges: Edge[] }
export type CutMesh = {
  geometry: T.BufferGeometry
  materials: T.Material[]
  center: T.Vector3
  hulls: Map<string, number[]>
  capTriangles: number
}
export type BodyPart = CutMesh & { bone: T.Object3D }
const EPS = 1e-5,
  v = () => new T.Vector3()
const capMaterial = new T.MeshStandardMaterial({
  color: 0x827d64,
  roughness: 0.93,
  metalness: 0.06,
  side: T.DoubleSide,
  vertexColors: true,
})
daylight(capMaterial)
const makeHalf = (): Half => ({ materials: new Map(), hulls: new Map() })
function stream(h: Half, m: T.Material) {
  let s = h.materials.get(m)
  if (!s) {
    s = { p: [], n: [], uv: [], c: [] }
    h.materials.set(m, s)
  }
  return s
}
function intersectEdges(
  tri: T.Vector3[],
  distances: number[],
  out: T.Vector3[],
) {
  for (let i = 0; i < 3; i++) {
    const j = (i + 1) % 3,
      a = distances[i],
      b = distances[j]
    if (
      Math.abs(a) < EPS &&
      !out.some((p) => p.distanceToSquared(tri[i]) < EPS * EPS)
    )
      out.push(tri[i].clone())
    if ((a > EPS && b < -EPS) || (a < -EPS && b > EPS))
      out.push(tri[i].clone().lerp(tri[j], a / (a - b)))
  }
}
function partOf(mesh: T.Object3D) {
  if (mesh.name === 'SculptedMantle') return 'Cape'
  for (let n: T.Object3D | null = mesh; n; n = n.parent)
    if (
      /^(Weapon|Sheath|Chest|Pelvis|Head|Cape|Scarf|Tail|Thigh[LR]|Shin[LR]|Arm[LR]|Fore[LR]|Leg\w*|Knee\w*|Paw\w*)$/.test(
        n.name,
      )
    )
      return n.name
  return 'body'
}
function jointBone(mesh: T.Object3D, root: T.Object3D) {
  for (let node: T.Object3D | null = mesh; node && node !== root; node = node.parent)
    if (
      /^(Pelvis|Chest|Head|Tail|(Arm|Fore|Thigh|Shin)[LR]|(Leg|Knee)[FB][LR])$/.test(node.name)
    )
      return node
  return root
}
const vecs = [v(), v(), v()],
  dist = [0, 0, 0],
  bary0 = v(),
  bary1 = v(),
  delta = v(),
  normal = v()
const box = new T.Box3(),
  sphere = new T.Sphere()
// Cut the sampled pose rather than the neutral skin used to author the mesh.
function posedPositions(mesh: T.Mesh) {
  if (!(mesh instanceof T.SkinnedMesh)) return undefined
  mesh.updateMatrixWorld(true)
  return Array.from({ length: mesh.geometry.attributes.position.count }, (_, i) =>
    mesh.getVertexPosition(i, v()).applyMatrix4(mesh.matrixWorld))
}
function posedJoint(mesh: T.SkinnedMesh, vertex: number, root: T.Object3D) {
  const indices = mesh.geometry.attributes.skinIndex, weights = mesh.geometry.attributes.skinWeight
  let slot = 0
  for (let i = 1; i < 4; i++) if (weights.getComponent(vertex,i) > weights.getComponent(vertex,slot)) slot = i
  return jointBone(mesh.skeleton.bones[indices.getComponent(vertex,slot)], root)
}
function sweepDirection(sw: Sweep) {
  return sw.b1.clone().sub(sw.b0).add(delta.subVectors(sw.a1, sw.a0)).normalize()
}
// The capsule has more reach than a single mesh triangle. Keep the angle of
// its accepted swing when placing a visual cut through the target's core.
export function sweepPlane(
  sw: Sweep,
  point: T.Vector3,
  forward: T.Vector3,
): ContactPlane {
  const direction = sweepDirection(sw)
  if (direction.lengthSq() < 0.5) direction.copy(forward)
  const normal = v()
    .subVectors(sw.b0, sw.a0)
    .add(delta.subVectors(sw.b1, sw.a1))
    .cross(direction)
    .normalize()
  if (normal.lengthSq() < 0.5) normal.set(0, 1, 0)
  return { point, normal, direction }
}
export function findCut(
  root: T.Object3D,
  sw: Sweep,
  near: T.Vector3,
): ContactPlane | null {
  root.updateWorldMatrix(true, true)
  box.setFromPoints([sw.a0, sw.b0, sw.a1, sw.b1]).expandByScalar(0.001)
  let best: ContactPlane | null = null,
    error = Infinity
  const motion = sweepDirection(sw)
  const samples = new Map<T.Mesh, T.Vector3[]>()
  for (const triangle of [
    new T.Triangle(sw.a0, sw.b0, sw.b1),
    new T.Triangle(sw.a0, sw.b1, sw.a1),
  ]) {
    triangle.getNormal(normal)
    if (normal.lengthSq() < 0.5) continue
    const plane = new T.Plane().setFromNormalAndCoplanarPoint(
      normal,
      triangle.a,
    )
    root.traverseVisible((obj) => {
      if (!(obj instanceof T.Mesh) || obj.name === 'DistantSilhouette') return
      const part = partOf(obj)
      if (part === 'Weapon' || part === 'Sheath' || part === 'Scarf') return
      const g = obj.geometry
      let posed = samples.get(obj)
      if (!posed && obj instanceof T.SkinnedMesh) {
        posed = posedPositions(obj)!
        samples.set(obj, posed)
      }
      if (posed) sphere.setFromPoints(posed)
      else {
        if (!g.boundingSphere) g.computeBoundingSphere()
        sphere.copy(g.boundingSphere!).applyMatrix4(obj.matrixWorld)
      }
      if (
        !box.intersectsSphere(sphere) ||
        Math.abs(plane.distanceToPoint(sphere.center)) > sphere.radius
      )
        return
      const pos = g.attributes.position,
        ix = g.index,
        count = ix?.count ?? pos.count
      for (let j = 0; j < count; j += 3) {
        for (let k = 0; k < 3; k++) {
          const i = ix ? ix.getX(j + k) : j + k
          if (posed) vecs[k].copy(posed[i])
          else vecs[k].fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld)
          dist[k] = plane.distanceToPoint(vecs[k])
        }
        if (dist.every((x) => x > EPS) || dist.every((x) => x < -EPS)) continue
        const pts: T.Vector3[] = []
        intersectEdges(vecs, dist, pts)
        if (pts.length < 2) continue
        triangle.getBarycoord(pts[0], bary0)
        triangle.getBarycoord(pts[1], bary1)
        let lo = 0,
          hi = 1
        for (let k = 0; k < 3; k++) {
          const a = bary0.getComponent(k),
            d = bary1.getComponent(k) - a
          if (Math.abs(d) < 1e-9) {
            if (a < -EPS) {
              hi = -1
              break
            }
          } else if (d > 0) lo = Math.max(lo, (-EPS - a) / d)
          else hi = Math.min(hi, (-EPS - a) / d)
        }
        if (lo > hi) continue
        const point = pts[0].lerp(pts[1], (lo + hi) * 0.5),
          score = point.distanceToSquared(near)
        if (score < error) {
          error = score
          best = { point, normal: normal.clone(), direction: motion.clone() }
        }
      }
    })
  }
  return best
}
const mix = (a: Vertex, b: Vertex, t: number): Vertex => ({
  p: a.p.clone().lerp(b.p, t),
  n: a.n.clone().lerp(b.n, t).normalize(),
  uv: a.uv.clone().lerp(b.uv, t),
  c: a.c.clone().lerp(b.c, t),
})
function append(h: Half, m: T.Material, poly: Vertex[], part: string) {
  if (poly.length < 3) return
  const s = stream(h, m)
  let pts = h.hulls.get(part)
  if (!pts) {
    pts = []
    h.hulls.set(part, pts)
  }
  for (const k of poly) pts.push(k.p.x, k.p.y, k.p.z)
  for (let i = 1; i < poly.length - 1; i++)
    for (const k of [poly[0], poly[i], poly[i + 1]]) {
      s.p.push(k.p.x, k.p.y, k.p.z)
      s.n.push(k.n.x, k.n.y, k.n.z)
      s.uv.push(k.uv.x, k.uv.y)
      s.c.push(k.c.r, k.c.g, k.c.b)
    }
}
type Edge = [T.Vector3, T.Vector3]
function contours(edges: Edge[]) {
  const key = (p: T.Vector3) =>
    [p.x, p.y, p.z].map((n) => Math.round(n * 2500)).join('/')
  const pos = new Map<string, T.Vector3>(),
    links = new Map<string, Set<string>>()
  for (const [p, q] of edges) {
    const a = key(p),
      b = key(q)
    if (a === b) continue
    pos.set(a, p)
    pos.set(b, q)
    if (!links.has(a)) links.set(a, new Set())
    if (!links.has(b)) links.set(b, new Set())
    links.get(a)!.add(b)
    links.get(b)!.add(a)
  }
  const loops: T.Vector3[][] = []
  for (const [first, adj] of links) {
    while (adj.size) {
      const loop = [pos.get(first)!]
      let current = first
      for (let count = 0; count <= edges.length; count++) {
        const next = links.get(current)?.values().next().value as
          | string
          | undefined
        if (!next) break
        links.get(current)!.delete(next)
        links.get(next)!.delete(current)
        if (next === first) {
          if (loop.length > 2) loops.push(loop)
          break
        }
        loop.push(pos.get(next)!)
        current = next
      }
    }
  }
  return loops
}
function cap(halves: Half[], edges: Edge[], cut: ContactPlane) {
  const axis =
    Math.abs(cut.normal.y) < 0.85
      ? new T.Vector3(0, 1, 0)
      : new T.Vector3(1, 0, 0)
  const u = axis.cross(cut.normal).normalize(),
    vAxis = cut.normal.clone().cross(u),
    col = new T.Color(0.86, 0.83, 0.7)
  let tris = 0
  for (const loop of contours(edges)) {
    const uv = loop.map((p) => new T.Vector2(p.dot(u), p.dot(vAxis)))
    for (const [a, b, c] of T.ShapeUtils.triangulateShape(uv, [])) {
      const face = new T.Triangle(loop[a], loop[b], loop[c])
      if (face.getArea() < 1e-8) continue
      const winding = face.getNormal(v()).dot(cut.normal)
      if (Math.abs(winding) < 0.9) continue
      for (let side = 0; side < 2; side++) {
        const n = cut.normal.clone().multiplyScalar(side === 0 ? -1 : 1),
          s = stream(halves[side], capMaterial)
        for (const i of winding * (side === 0 ? -1 : 1) > 0
          ? [a, b, c]
          : [a, c, b]) {
          const p = loop[i]
          s.p.push(p.x, p.y, p.z)
          s.n.push(n.x, n.y, n.z)
          s.uv.push(uv[i].x, uv[i].y)
          s.c.push(col.r, col.g, col.b)
        }
      }
      tris++
    }
  }
  return tris
}
export function bisect(root: T.Object3D, cut: ContactPlane): CutMesh[] {
  const sides = bakeBody(root, cut, false)
  if (sides.every((parts) => parts.length)) return sides.map(([part]) => part)
  for (const parts of sides) for (const part of parts) part.geometry.dispose()
  return []
}
export function bakeBody(
  root: T.Object3D,
  cut: ContactPlane | null,
  articulate = true,
): BodyPart[][] {
  const sections = new Map<T.Object3D, Section>()
  const sectionFor = (bone: T.Object3D) => {
    let section = sections.get(bone)
    if (!section) {
      section = { halves: [makeHalf(), makeHalf()], edges: [] }
      sections.set(bone, section)
    }
    return section
  }
  const plane = cut && new T.Plane().setFromNormalAndCoplanarPoint(cut.normal, cut.point)
  root.updateWorldMatrix(true, true)
  root.traverseVisible((obj) => {
    if (!(obj instanceof T.Mesh) || obj.name === 'DistantSilhouette') return
    const skin = obj instanceof T.SkinnedMesh ? obj : undefined
    const bone = articulate ? skin ? root.getObjectByName('Chest') ?? root : jointBone(obj, root) : root
    const { halves, edges } = sectionFor(bone)
    const closed = obj.name !== 'SculptedMantle'
    const g = obj.geometry,
      pos = g.attributes.position,
      uv = g.attributes.uv,
      col = g.attributes.color,
      norm = g.attributes.normal,
      idx = g.index
    const ns = new T.Matrix3().getNormalMatrix(obj.matrixWorld),
      part = partOf(obj)
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
    const groups =
      Array.isArray(obj.material) && g.groups.length
        ? g.groups
        : [{ start: 0, count: idx?.count ?? pos.count, materialIndex: 0 }]
    const vertices: Vertex[] = [],
      ds: number[] = []
    const posed = posedPositions(obj)
    const direction = new T.Vector4()
    const joints = articulate && skin && closed
      ? Array.from({ length: pos.count }, (_, i) => posedJoint(skin, i, root)) : undefined
    for (let i = 0; i < pos.count; i++) {
      const p = posed?.[i] ?? v().fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld)
      const n = v().fromBufferAttribute(norm, i)
      if (skin) {
        // Transform a direction with w=0 so that joint translation does not skew the normal.
        direction.set(n.x,n.y,n.z,0)
        skin.applyBoneTransform(i,direction)
        n.set(direction.x,direction.y,direction.z)
      }
      vertices.push({
        p,
        n: n.applyNormalMatrix(ns),
        uv: uv ? new T.Vector2(uv.getX(i), uv.getY(i)) : new T.Vector2(),
        c: col
          ? new T.Color(col.getX(i), col.getY(i), col.getZ(i))
          : new T.Color(1, 1, 1),
      })
      if (plane) ds.push(plane.distanceToPoint(p))
    }
    for (const group of groups)
      for (let j = group.start; j < group.start + group.count; j += 3) {
        const ids = [j, j + 1, j + 2].map((i) => (idx ? idx.getX(i) : i)),
          tri = ids.map((i) => vertices[i]),
          m = mats[group.materialIndex ?? 0]
        if (!m?.visible) continue
        const joint = joints && (joints[ids[0]] === joints[ids[1]] || joints[ids[0]] === joints[ids[2]]
          ? joints[ids[0]] : joints[ids[1]])
        const collisionPart = joint?.name || part
        if (!plane) {
          append(joint ? sectionFor(joint).halves[0] : halves[0], m, tri, collisionPart)
          continue
        }
        const d = ids.map((i) => ds[i])
        const onPlane = d
          .map((distance, k) => (Math.abs(distance) <= EPS ? k : -1))
          .filter((k) => k >= 0)
        if (closed && onPlane.length === 2)
          edges.push([tri[onPlane[0]].p, tri[onPlane[1]].p])
        if (d.every((x) => x >= -EPS)) {
          append(halves[0], m, tri, collisionPart)
          continue
        }
        if (d.every((x) => x <= EPS)) {
          append(halves[1], m, tri, collisionPart)
          continue
        }
        const positive: Vertex[] = [],
          negative: Vertex[] = [],
          cutEdge: T.Vector3[] = []
        for (let k = 0; k < 3; k++) {
          const i = (k + 1) % 3
          if (d[k] >= -EPS) positive.push(tri[k])
          if (d[k] <= EPS) negative.push(tri[k])
          if (Math.abs(d[k]) <= EPS) cutEdge.push(tri[k].p)
          if ((d[k] > EPS && d[i] < -EPS) || (d[k] < -EPS && d[i] > EPS)) {
            const p = mix(tri[k], tri[i], d[k] / (d[k] - d[i]))
            positive.push(p)
            negative.push(p)
            cutEdge.push(p.p)
          }
        }
        if (closed && cutEdge.length >= 2) edges.push([cutEdge[0], cutEdge[1]])
        append(halves[0], m, positive, collisionPart)
        append(halves[1], m, negative, collisionPart)
      }
  })
  const sides: BodyPart[][] = cut ? [[], []] : [[]]
  for (const [bone, { halves, edges }] of sections) {
    const capTriangles = cut ? cap(halves, edges, cut) : 0
    for (const [side, parts] of sides.entries()) {
      const half = halves[side]
      if (half.materials.size) parts.push({ ...bakeHalf(half, capTriangles), bone })
    }
  }
  return sides
}
function bakeHalf(h: Half, capTriangles: number): CutMesh {
  const geometry = new T.BufferGeometry(),
    materials: T.Material[] = [],
    bounds = new T.Box3()
  const p: number[] = [],
    n: number[] = [],
    uv: number[] = [],
    c: number[] = []
  for (const [m, s] of h.materials) {
    geometry.addGroup(p.length / 3, s.p.length / 3, materials.length)
    materials.push(m)
    for (let i = 0; i < s.p.length; i += 3)
      bounds.expandByPoint(delta.fromArray(s.p, i))
    for (const [to, from] of [
      [p, s.p],
      [n, s.n],
      [uv, s.uv],
      [c, s.c],
    ])
      for (const x of from) to.push(x)
  }
  const center = bounds.getCenter(v())
  for (const points of [p, ...h.hulls.values()])
    for (let i = 0; i < points.length; i += 3) {
      points[i] -= center.x
      points[i + 1] -= center.y
      points[i + 2] -= center.z
    }
  geometry.setAttribute('position', new T.Float32BufferAttribute(p, 3))
  geometry.setAttribute('normal', new T.Float32BufferAttribute(n, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setAttribute('color', new T.Float32BufferAttribute(c, 3))
  geometry.computeBoundingSphere()
  return { geometry, materials, center, hulls: h.hulls, capTriangles }
}
