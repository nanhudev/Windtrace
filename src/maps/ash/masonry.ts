import * as T from 'three'
import RAPIER from '@dimforge/rapier3d-compat'

export type Finish = 'stone' | 'limestone' | 'shadow' | 'iron'
export type RuinMaterials = Record<Finish, T.MeshStandardMaterial>
export type Outline = ReadonlyArray<readonly [number, number]>
export type Section = { y: number; outline: Outline; rise?: readonly number[] }

/** A horizontal contour in clockwise order as viewed from above. Corners remain cut, not rounded. */
export function chamfer(w: number, d: number, c: number): Outline {
  const a = w / 2, b = d / 2, e = Math.min(c, a * .72, b * .72)
  return [[-a, -b + e], [-a + e, -b], [a - e, -b], [a, -b + e],
    [a, b - e], [a - e, b], [-a + e, b], [-a, b - e]]
}

/** Stone cutwaters and split capitals have deliberately different sections at their top and toe. */
export function loft(sections: Section[]) {
  const positions: number[] = [], n = sections[0].outline.length
  const point = (k: number, i: number): [number, number, number] => {
    const s = sections[k]
    return [s.outline[i][0], s.y + (s.rise?.[i] ?? 0), s.outline[i][1]]
  }
  for (let k = 0; k < sections.length - 1; k++) {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      positions.push(...point(k, i), ...point(k + 1, i), ...point(k + 1, j),
        ...point(k, i), ...point(k + 1, j), ...point(k, j))
    }
  }
  for (let i = 1; i < n - 1; i++) {
    positions.push(...point(0, 0), ...point(0, i), ...point(0, i + 1))
    const top = sections.length - 1
    positions.push(...point(top, 0), ...point(top, i + 1), ...point(top, i))
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  g.computeVertexNormals()
  return g
}

export function dressed(w: number, h: number, d: number, bevel = .08) {
  const b = Math.min(bevel, w * .1, d * .1, h * .25)
  const edge = Math.min(w, d) * .075
  return loft([
    { y: 0, outline: chamfer(w - 2 * b, d - 2 * b, edge) },
    { y: b, outline: chamfer(w, d, edge) },
    { y: h - b, outline: chamfer(w, d, edge) },
    { y: h, outline: chamfer(w - 2 * b, d - 2 * b, edge) },
  ])
}

type Triangles = { positions: number[]; normals: number[]; colors: number[]; weather: number[]; wallUV: number[] }
export function placement(x: number, y: number, z: number, yaw = 0) {
  return new T.Matrix4().makeRotationY(yaw).setPosition(x, y, z)
}

/** Bake each visible material once per district. Keep a separate watertight, unmodified collision mesh. */
export class Masonry {
  private batches = new Map<Finish, Triangles>()
  private solid: number[] = []
  constructor(private readonly materials: RuinMaterials) {}

  add(source: T.BufferGeometry, finish: Finish, matrix: T.Matrix4, tint = 1, collision = true) {
    const g = source.index ? source.toNonIndexed() : source
    // Local contact and crevice tones keep the broad surfaces quiet under moving sunlight.
    g.computeBoundingBox()
    const { min, max } = g.boundingBox!
    const bottom = min.y, height = Math.max(.05, max.y - bottom)
    const p = g.getAttribute('position'), n = g.getAttribute('normal')
    const v = new T.Vector3(), normal = new T.Vector3(), normalMatrix = new T.Matrix3().getNormalMatrix(matrix)
    let batch = this.batches.get(finish)
    if (!batch) {
      batch = { positions: [], normals: [], colors: [], weather: [], wallUV: [] }
      this.batches.set(finish, batch)
    }
    const wallUV = g.getAttribute('ashWallUV')
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i)
      const elevation = T.MathUtils.smoothstep((v.y - bottom) / height, 0, .64)
      // The thin sloping faces of dressed arrises catch wear first. Store it
      // per face so a worn corner never brightens the whole adjoining wall.
      const localUp = Math.abs(n.getY(i))
      const arris = 4*localUp*(1-localUp)
      const top = T.MathUtils.smoothstep(v.y, max.y-Math.min(height,.95), max.y)
      const toe = 1-T.MathUtils.smoothstep(v.y, bottom, bottom+Math.min(height,.85))
      batch.wallUV.push(wallUV?.getX(i) ?? 0, wallUV?.getY(i) ?? 0, wallUV?.getZ(i) ?? 0)
      batch.weather.push(toe, arris, Math.max(top, .46*elevation))
      v.applyMatrix4(matrix)
      normal.fromBufferAttribute(n, i).applyMatrix3(normalMatrix).normalize()
      const occlusion = (.82 + .18 * elevation) * (normal.y < -.2 ? .78 : 1)
      const c = tint * occlusion
      batch.positions.push(v.x, v.y, v.z)
      batch.normals.push(normal.x, normal.y, normal.z)
      batch.colors.push(c, c, c)
      if (collision) this.solid.push(v.x, v.y, v.z)
    }
    source.dispose()
    if (g !== source) g.dispose()
  }

  finish(parent: T.Group, physics: RAPIER.World, body: RAPIER.RigidBody) {
    for (const [finish, data] of this.batches) {
      const g = new T.BufferGeometry()
      g.setAttribute('position', new T.Float32BufferAttribute(data.positions, 3))
      g.setAttribute('normal', new T.Float32BufferAttribute(data.normals, 3))
      g.setAttribute('color', new T.Float32BufferAttribute(data.colors, 3))
      g.setAttribute('ashWallUV', new T.Float32BufferAttribute(data.wallUV, 3))
      g.setAttribute('ashPatina', new T.Float32BufferAttribute(data.weather, 3))
      g.computeBoundingSphere()
      const mesh = new T.Mesh(g, this.materials[finish])
      mesh.name = parent.name + ' / ' + finish
      mesh.castShadow = true
      mesh.receiveShadow = true
      parent.add(mesh)
    }
    // Weld positions on the collision side so Rapier treats coplanar triangle joins as internal.
    if (this.solid.length) {
      const vertices = new Float32Array(this.solid)
      const indices = Uint32Array.from({ length: vertices.length / 3 }, (_, i) => i)
      physics.createCollider(RAPIER.ColliderDesc.trimesh(vertices, indices,
        RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES).setFriction(.82), body)
    }
    this.batches.clear()
    this.solid = []
  }
}
