import * as T from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { hash } from './terrain'

const up = new T.Vector3(0, 1, 0)
export const quatY = (yaw: number) => new T.Quaternion().setFromAxisAngle(up, yaw)

interface Cell { geometry: T.BufferGeometry; material: T.Material; matrices: T.Matrix4[]; range: number; shadow: boolean }
interface RenderCell { mesh: T.InstancedMesh; distant?: T.InstancedMesh; sphere: T.Sphere; range: number; shadow: boolean }
export class Props {
  readonly cube = new T.BoxGeometry(1, 1, 1)
  readonly trunk = new T.CylinderGeometry(0.34, 0.5, 1, 9, 1)
  readonly cone = new T.CylinderGeometry(0.075, 0.5, 1, 7, 1)
  readonly stone = stoneGeometry()
  private cells = new Map<string, Cell>()
  private renderCells: RenderCell[] = []
  private fallback = new Map<T.BufferGeometry, T.BufferGeometry>([
    [this.trunk, new T.CylinderGeometry(.34, .5, 1, 5)],
    [this.cone, new T.CylinderGeometry(.075, .5, 1, 5)],
    [this.stone, stoneGeometry(0)],
  ])
  private geometries = new Set<T.BufferGeometry>([this.cube, this.trunk, this.cone, this.stone, ...this.fallback.values()])
  private tempMatrix = new T.Matrix4()
  constructor(private root: T.Group, private world: RAPIER.World) {}
  add(geometry: T.BufferGeometry, material: T.Material, x: number, y: number, z: number,
    sx: number, sy: number, sz: number, rotation: number | T.Quaternion = 0, range = 125, shadow = true) {
    this.geometries.add(geometry)
    const key = [Math.floor(x / 49), Math.floor(z / 49), geometry.id, material.uuid, range, +shadow].join('/')
    let cell = this.cells.get(key)
    if (!cell) {
      cell = { geometry, material, matrices: [], range, shadow }
      this.cells.set(key, cell)
    }
    const q = typeof rotation === 'number' ? quatY(rotation) : rotation
    cell.matrices.push(new T.Matrix4().compose(new T.Vector3(x, y, z), q, new T.Vector3(sx, sy, sz)))
  }
  beam(a: T.Vector3, b: T.Vector3, width: number, depth: number, material: T.Material, range?: number,
    geometry: T.BufferGeometry = this.cube, collision = false) {
    const path = b.clone().sub(a), middle = a.clone().lerp(b, 0.5)
    const q = new T.Quaternion().setFromUnitVectors(up, path.clone().normalize())
    this.add(geometry, material, middle.x, middle.y, middle.z, width, path.length(), depth, q, range)
    if (collision) this.box(middle.x, middle.y, middle.z, width / 2, path.length() / 2, depth / 2, q)
  }
  box(x: number, y: number, z: number, hx: number, hy: number, hz: number, q: number | T.Quaternion = 0) {
    return this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z)
      .setRotation(typeof q === 'number' ? quatY(q) : q))
  }
  solid(geometry: T.BufferGeometry, x: number, y: number, z: number,
    sx: number, sy: number, sz: number, q: number | T.Quaternion = 0) {
    const data = geometry.attributes.position, v = new T.Vector3(), vertices = new Float32Array(data.count * 3)
    this.tempMatrix.compose(new T.Vector3(x, y, z), typeof q === 'number' ? quatY(q) : q, new T.Vector3(sx, sy, sz))
    for (let i = 0; i < data.count; i++) v.fromBufferAttribute(data, i).applyMatrix4(this.tempMatrix).toArray(vertices, i * 3)
    const hull = RAPIER.ColliderDesc.convexHull(vertices)
    if (hull) return this.world.createCollider(hull)
  }
  cylinder(x: number, y: number, z: number, r: number, half: number) {
    this.world.createCollider(RAPIER.ColliderDesc.cylinder(half, r).setTranslation(x, y, z))
  }
  flush() {
    for (const { geometry, material, matrices, range, shadow } of this.cells.values()) {
      const mesh = new T.InstancedMesh(geometry, material, matrices.length)
      matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix))
      mesh.computeBoundingSphere()
      mesh.receiveShadow = true
      mesh.castShadow = shadow
      this.root.add(mesh)
      const lite = this.fallback.get(geometry)
      let distant: T.InstancedMesh | undefined
      if (lite && range > 88) {
        distant = new T.InstancedMesh(lite, material, matrices.length)
        matrices.forEach((matrix, i) => distant!.setMatrixAt(i, matrix))
        distant.boundingSphere = mesh.boundingSphere
        distant.receiveShadow = true
        distant.visible = false
        this.root.add(distant)
      }
      this.renderCells.push({ mesh, distant, sphere: mesh.boundingSphere!, range, shadow })
    }
    this.cells.clear()
  }
  update(camera: T.Camera, target: T.Vector3) {
    for (const { mesh, distant, sphere, range, shadow } of this.renderCells) {
      const near = sphere.center.distanceToSquared(camera.position)
      const visible = near < (range + sphere.radius) ** 2
      const cast = shadow && sphere.center.distanceToSquared(target) < (53 + sphere.radius) ** 2
      mesh.visible = visible && (!distant || near < (57 + sphere.radius) ** 2)
      mesh.castShadow = cast
      if (distant) {
        distant.visible = visible && !mesh.visible
        distant.castShadow = cast
      }
    }
  }
  dispose() {
    for (const { mesh, distant } of this.renderCells) { mesh.dispose(); distant?.dispose() }
    for (const geometry of this.geometries) geometry.dispose()
  }
}

function stoneGeometry(detail = 1) {
  const source = new T.IcosahedronGeometry(0.52, detail)
  const pos = source.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    const n = 0.8 + hash(Math.round(x * 370) + Math.round(z * 130), Math.round(y * 570)) * 0.26
    pos.setXYZ(i, x * n + y * .21, Math.max(-.42, y * n), z * n - y * .14)
  }
  source.computeVertexNormals()
  return source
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

