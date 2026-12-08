import * as T from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { clamp, fractal, hash, MAP_SHADOW_LAYER, type Height } from './terrain'

const up = new T.Vector3(0, 1, 0)
export const quatY = (yaw: number) => new T.Quaternion().setFromAxisAngle(up, yaw)

interface Piece {
  geometry: T.BufferGeometry
  matrix: T.Matrix4
  sphere: T.Sphere
  range: number
  casts: boolean
}
interface Span { start: number; count: number }
interface DrawPiece { piece: Piece; close: Span; distant: Span }
interface Selection { batch: PackedProps; distance: number; span: Span; lower: Span }

class PackedProps {
  readonly mesh: T.Mesh
  private readonly source: Uint32Array
  private readonly indices: T.BufferAttribute
  private readonly pieces: DrawPiece[]
  private readonly volume = new T.Sphere()
  private count = 0

  constructor(pieces: Piece[], material: T.Material, height: Height, lod: Map<T.BufferGeometry, T.BufferGeometry>,
    readonly shadow = false) {
    const sources: { piece: Piece; geometry: T.BufferGeometry; span: Span }[] = []
    let vertexCount = 0, indexCount = 0
    const register = (piece: Piece, geometry: T.BufferGeometry) => {
      const count = geometry.index?.count ?? geometry.attributes.position.count
      const span = { start: indexCount, count }
      sources.push({ piece, geometry, span })
      vertexCount += geometry.attributes.position.count
      indexCount += count
      return span
    }
    this.pieces = pieces.map(piece => {
      const far = lod.get(piece.geometry)
      const close = register(piece, shadow ? far ?? piece.geometry : piece.geometry)
      return { piece, close, distant: !shadow && far ? register(piece, far) : close }
    })
    const positions = new Float32Array(vertexCount * 3)
    const normals = new Float32Array(vertexCount * 3)
    const uv = shadow ? undefined : new Float32Array(vertexCount * 2)
    const color = shadow ? undefined : new Float32Array(vertexCount * 3)
    const blend = shadow ? undefined : new Float32Array(vertexCount * 2)
    const point = new T.Vector3(), normal = new T.Vector3(), normalMatrix = new T.Matrix3()
    this.source = new Uint32Array(indexCount)
    let offset = 0
    for (const { piece, geometry, span } of sources) {
      const attributes = geometry.attributes
      if (!attributes.normal) geometry.computeVertexNormals()
      normalMatrix.getNormalMatrix(piece.matrix)
      const tint = .84 + .24 * hash(Math.floor(piece.sphere.center.x * 3), Math.floor(piece.sphere.center.z * 5))
      for (let i = 0; i < attributes.position.count; i++) {
        const j = offset + i
        point.fromBufferAttribute(attributes.position, i).applyMatrix4(piece.matrix).toArray(positions, j * 3)
        normal.fromBufferAttribute(attributes.normal, i).applyNormalMatrix(normalMatrix).toArray(normals, j * 3)
        if (uv && color && blend) {
          uv[j * 2] = attributes.uv?.getX(i) ?? attributes.position.getX(i)
          uv[j * 2 + 1] = attributes.uv?.getY(i) ?? attributes.position.getZ(i)
          color[j * 3] = (attributes.color?.getX(i) ?? 1) * tint
          color[j * 3 + 1] = (attributes.color?.getY(i) ?? 1) * tint
          color[j * 3 + 2] = (attributes.color?.getZ(i) ?? 1) * tint
          const above = Math.max(0, point.y - height(point.x, point.z))
          const contact = Math.max(0, 1 - above / clamp(piece.sphere.radius * .31, .42, 2.1))
          blend[j * 2] = contact
          blend[j * 2 + 1] = Math.min(.89, contact * .43 + (attributes.sculptAO?.getX(i) ?? 0))
        }
      }
      for (let i = 0; i < span.count; i++) {
        this.source[span.start + i] = offset + (geometry.index?.getX(i) ?? i)
      }
      offset += attributes.position.count
    }
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.BufferAttribute(positions, 3))
    geometry.setAttribute('normal', new T.BufferAttribute(normals, 3))
    if (uv && color && blend) {
      geometry.setAttribute('uv', new T.BufferAttribute(uv, 2))
      geometry.setAttribute('color', new T.BufferAttribute(color, 3))
      geometry.setAttribute('labBlend', new T.BufferAttribute(blend, 2))
    }
    this.indices = new T.BufferAttribute(new Uint32Array(indexCount), 1).setUsage(T.DynamicDrawUsage)
    geometry.setIndex(this.indices)
    geometry.setDrawRange(0, 0)
    this.mesh = new T.Mesh(geometry, material)
    this.mesh.frustumCulled = false
    this.mesh.receiveShadow = !shadow
    if (shadow) {
      this.mesh.castShadow = true
      this.mesh.layers.set(MAP_SHADOW_LAYER)
    }
  }

  gather(camera: T.Camera, focus: T.Vector3, view: T.Frustum, list: Selection[]) {
    this.count = 0
    for (const { piece, close, distant } of this.pieces) {
      const { sphere, range } = piece
      const distance = sphere.center.distanceTo(camera.position)
      const fromFocus = this.shadow ? sphere.center.distanceTo(focus) : distance
      if (this.shadow) {
        if (fromFocus > 49 + sphere.radius) continue
      } else {
        if (distance > range + sphere.radius) continue
        this.volume.copy(sphere)
        this.volume.radius += 3.4 + distance * .115
        if (!view.intersectsSphere(this.volume)) continue
      }
      const detailed = close.count > distant.count * 4 ? 12.8 : 23.5
      const span = distance - sphere.radius * .38 < detailed ? close : distant
      list.push({ batch: this, distance: Math.max(0, fromFocus - sphere.radius * .71), span, lower: distant })
    }
  }

  append(span: Span) {
    if (!span.count) return
    const array = this.indices.array as Uint32Array
    array.set(this.source.subarray(span.start, span.start + span.count), this.count)
    this.count += span.count
  }

  finish() {
    this.mesh.visible = this.count > 0
    this.mesh.geometry.setDrawRange(0, this.count)
    if (!this.count) return
    this.indices.clearUpdateRanges()
    this.indices.addUpdateRange(0, this.count)
    this.indices.needsUpdate = true
  }
}

export class Props {
  readonly cube = new T.BoxGeometry(1, 1, 1)
  readonly trunk = new T.CylinderGeometry(.32, .5, 1, 10)
  readonly cone = new T.CylinderGeometry(.075, .5, 1, 7)
  readonly stone = weatheredStone(2)
  private readonly materials = new Map<T.Material, Piece[]>()
  private readonly all: Piece[] = []
  private readonly colliders: RAPIER.Collider[] = []
  private readonly batches: PackedProps[] = []
  private readonly models = new Set<T.BufferGeometry>()
  private readonly lod = new Map<T.BufferGeometry, T.BufferGeometry>([
    [this.trunk, new T.CylinderGeometry(.32, .5, 1, 5)],
    [this.cone, new T.CylinderGeometry(.075, .5, 1, 5)],
    [this.stone, weatheredStone(0)],
  ])
  private readonly shadowShapes = new Map<T.BufferGeometry, T.BufferGeometry>()
  private readonly shadowMaterial = new T.MeshBasicMaterial({ side: T.DoubleSide })
  private readonly cull = new T.Frustum()
  private readonly projection = new T.Matrix4()
  private readonly previousCamera = new T.Vector3(Infinity, 0, 0)
  private readonly previousFocus = new T.Vector3(Infinity, 0, 0)
  private readonly previousDirection = new T.Vector3()
  private readonly direction = new T.Vector3()
  private aspect = 0

  constructor(private root: T.Group, private world: RAPIER.World, private height: Height,
    private budget?: { readonly visual: number; readonly shadows: number }) {
    for (const model of [this.cube, this.trunk, this.cone, this.stone, ...this.lod.values()]) this.models.add(model)
  }

  detail(geometry: T.BufferGeometry, distant: T.BufferGeometry) {
    this.lod.set(geometry, distant)
    this.models.add(distant)
  }

  shadowDetail(geometry: T.BufferGeometry, proxy: T.BufferGeometry) {
    this.shadowShapes.set(geometry, proxy)
    this.models.add(proxy)
  }

  add(geometry: T.BufferGeometry, material: T.Material, x: number, y: number, z: number,
    sx: number, sy: number, sz: number, rotation: number | T.Quaternion = 0, range = 125, casts = true) {
    this.models.add(geometry)
    if (!geometry.boundingSphere) geometry.computeBoundingSphere()
    const q = typeof rotation === 'number' ? quatY(rotation) : rotation
    const matrix = new T.Matrix4().compose(new T.Vector3(x, y, z), q, new T.Vector3(sx, sy, sz))
    const piece = { geometry, matrix, range, casts, sphere: geometry.boundingSphere!.clone().applyMatrix4(matrix) }
    let pieces = this.materials.get(material)
    if (!pieces) this.materials.set(material, pieces = [])
    pieces.push(piece)
    this.all.push(piece)
  }

  beam(a: T.Vector3, b: T.Vector3, width: number, depth: number, material: T.Material, range?: number,
    geometry: T.BufferGeometry = this.cube, collision = false) {
    const path = b.clone().sub(a), middle = a.clone().lerp(b, .5)
    const q = new T.Quaternion().setFromUnitVectors(up, path.clone().normalize())
    this.add(geometry, material, middle.x, middle.y, middle.z, width, path.length(), depth, q, range)
    if (collision) this.box(middle.x, middle.y, middle.z, width / 2, path.length() / 2, depth / 2, q)
  }

  box(x: number, y: number, z: number, hx: number, hy: number, hz: number, q: number | T.Quaternion = 0) {
    return this.collider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z)
      .setRotation(typeof q === 'number' ? quatY(q) : q))
  }

  solid(geometry: T.BufferGeometry, x: number, y: number, z: number,
    sx: number, sy: number, sz: number, q: number | T.Quaternion = 0) {
    const data = geometry.attributes.position, point = new T.Vector3(), vertices = new Float32Array(data.count * 3)
    const matrix = new T.Matrix4().compose(new T.Vector3(x, y, z), typeof q === 'number' ? quatY(q) : q, new T.Vector3(sx, sy, sz))
    for (let i = 0; i < data.count; i++) point.fromBufferAttribute(data, i).applyMatrix4(matrix).toArray(vertices, i * 3)
    const hull = RAPIER.ColliderDesc.convexHull(vertices)
    if (hull) return this.collider(hull)
  }

  cylinder(x: number, y: number, z: number, r: number, half: number, cameraOnly = false) {
    return this.collider(RAPIER.ColliderDesc.cylinder(half,r).setTranslation(x,y,z).setSensor(cameraOnly))
  }

  surface(vertices: number[], faces: number[]) {
    return this.collider(RAPIER.ColliderDesc.trimesh(new Float32Array(vertices),new Uint32Array(faces)))
  }

  private collider(desc: RAPIER.ColliderDesc) {
    const collider = this.world.createCollider(desc)
    this.colliders.push(collider)
    return collider
  }

  flush() {
    for (const [material, pieces] of this.materials) {
      if (material instanceof T.MeshStandardMaterial) material.vertexColors = true
      this.batches.push(new PackedProps(pieces, material, this.height, this.lod))
    }
    this.batches.push(new PackedProps(this.all.filter(p => p.casts), this.shadowMaterial, this.height,
      new Map([...this.lod, ...this.shadowShapes]), true))
    for (const batch of this.batches) this.root.add(batch.mesh)
    this.materials.clear()
    this.all.length = 0
  }

  update(camera: T.PerspectiveCamera, focus: T.Vector3) {
    camera.updateMatrixWorld()
    camera.getWorldDirection(this.direction)
    if (this.previousCamera.distanceToSquared(camera.position) < 2.7 ** 2 &&
      this.previousFocus.distanceToSquared(focus) < 3.6 ** 2 && this.previousDirection.dot(this.direction) > .993 &&
      this.aspect === camera.aspect) return
    this.previousCamera.copy(camera.position)
    this.previousDirection.copy(this.direction)
    this.previousFocus.copy(focus)
    this.aspect = camera.aspect
    this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.cull.setFromProjectionMatrix(this.projection)
    const visible: Selection[] = [], shadows: Selection[] = []
    for (const batch of this.batches) batch.gather(camera, focus, this.cull, batch.shadow ? shadows : visible)
    this.limit(visible, this.budget?.visual)
    this.limit(shadows, this.budget?.shadows)
    for (const s of visible) s.batch.append(s.span)
    for (const s of shadows) s.batch.append(s.span)
    for (const batch of this.batches) batch.finish()
  }

  private limit(list: Selection[], triangles?: number) {
    if (triangles === undefined) return
    let count = list.reduce((sum, p) => sum + p.span.count, 0)
    const cap = triangles * 3
    if (count <= cap) return
    list.sort((a, b) => b.distance - a.distance)
    for (const p of list) {
      if (p.lower.count >= p.span.count) continue
      count -= p.span.count - p.lower.count
      p.span = p.lower
      if (count <= cap) return
    }
    // Distant scenery can be omitted after exhausting its cheaper meshes.
    const omitted = { start: 0, count: 0 }
    for (const p of list) {
      if (p.distance < 19) break
      count -= p.span.count
      p.span = omitted
      if (count <= cap) return
    }
  }

  dispose() {
    for (const collider of this.colliders) this.world.removeCollider(collider, false)
    this.colliders.length = 0
    for (const batch of this.batches) batch.mesh.geometry.dispose()
    for (const geometry of this.models) geometry.dispose()
    this.shadowMaterial.dispose()
  }
}

export function weatheredStone(detail = 2, seed = 0) {
  const g = new T.IcosahedronGeometry(.55, detail)
  const p = g.attributes.position, ao = new Float32Array(p.count)
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    const erosion = fractal(x * 7 + z * 2 + seed, z * 8 + y * 4 - seed)
    const seam = Math.sin((y + x * .27 - z * .18) * 39 + erosion * 3)
    const r = .84 + erosion * .27 + seam * .043
    p.setXYZ(i, x * r + y * .23 - Math.max(0, x - .25) * .13,
      Math.max(-.40, y * r + (erosion - .5) * .073), z * r - y * .087)
    ao[i] = clamp((.14 - y) * .31 + (1 - erosion) * .083)
  }
  g.computeVertexNormals()
  g.setAttribute('sculptAO', new T.BufferAttribute(ao, 1))
  return g
}

export function meshAt(root: T.Object3D, geometry: T.BufferGeometry, material: T.Material,
  x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, yaw = 0) {
  const mesh = new T.Mesh(geometry, material)
  mesh.position.set(x, y, z)
  mesh.scale.set(sx, sy, sz)
  mesh.rotation.y = yaw
  mesh.castShadow = mesh.receiveShadow = true
  root.add(mesh)
  return mesh
}

export function local(origin: T.Vector3, angle: number, x: number, y: number, z: number) {
  const cos = Math.cos(angle), sin = Math.sin(angle)
  return new T.Vector3(origin.x + x * cos + z * sin, origin.y + y, origin.z - x * sin + z * cos)
}
