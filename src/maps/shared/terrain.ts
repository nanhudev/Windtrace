import * as T from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export const MAP_SHADOW_LAYER = 1
export type Point = readonly [x: number, y: number, z: number]
export type Height = (x: number, z: number) => number
export const clamp = (v: number, low = 0, high = 1) => Math.max(low, Math.min(high, v))
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export function smooth(low: number, high: number, v: number) {
  const t = clamp((v - low) / (high - low))
  return t * t * (3 - 2 * t)
}
export const fract = (v: number) => v - Math.floor(v)
export const hash = (x: number, z: number) => fract(Math.sin(x * 127.1 + z * 311.7) * 43758.5453)
export function noise(x: number, z: number) {
  const ix = Math.floor(x), iz = Math.floor(z)
  const fx = smooth(0, 1, x - ix), fz = smooth(0, 1, z - iz)
  return mix(mix(hash(ix, iz), hash(ix + 1, iz), fx), mix(hash(ix, iz + 1), hash(ix + 1, iz + 1), fx), fz)
}
export function fractal(x: number, z: number) {
  return noise(x, z) * 0.58 + noise(x * 2.07 + 34, z * 2.07) * 0.28 +
    noise(x * 4.19, z * 4.19 - 21) * 0.14
}
export function random(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) | 0
    return (seed >>> 0) / 4294967296
  }
}
export function route(points: readonly Point[]) {
  const curve = new T.CatmullRomCurve3(points.map(([x, y, z]) => new T.Vector3(x, y, z)))
  const samples = curve.getSpacedPoints(Math.ceil(curve.getLength() / 2.7))
  const segments = samples.slice(1).map((b, i) => {
    const a = samples[i], dx = b.x - a.x, dz = b.z - a.z
    return { a, b, dx, dz, inv: 1 / Math.max(0.001, dx * dx + dz * dz) }
  })
  return {
    curve,
    at(x: number, z: number, radius = 40) {
      let best = radius * radius, y = 0
      for (const { a, b, dx, dz, inv } of segments) {
        const ox = x - a.x, oz = z - a.z
        if (Math.abs(ox) > radius + 3 || Math.abs(oz) > radius + 3) continue
        const t = clamp((ox * dx + oz * dz) * inv)
        const dist = (ox - dx * t) ** 2 + (oz - dz * t) ** 2
        if (dist < best) {
          best = dist
          y = mix(a.y, b.y, t)
        }
      }
      return { d: Math.sqrt(best), y }
    },
  }
}
export function grade(h: Height, x: number, z: number, out: T.Vector2) {
  const k = 0.65
  return out.set((h(x + k, z) - h(x - k, z)) / (2 * k), (h(x, z + k) - h(x, z - k)) / (2 * k))
}
export type GroundPaint = (x: number, y: number, z: number, slope: number, color: T.Color) => void

export function makeGround(parent: T.Group, physics: RAPIER.World, size: number, model: Height,
  material: T.Material, paint: GroundPaint, tiles: number, subdivisions: number) {
  const resolution = tiles * subdivisions + 1, step = size / (resolution - 1), half = size / 2
  const field = new Float32Array(resolution * resolution)
  const vertices = new Float32Array(field.length * 3)
  const indices = new Uint32Array((resolution - 1) ** 2 * 6)
  for (let z = 0; z < resolution; z++) {
    for (let x = 0; x < resolution; x++) {
      const i = z * resolution + x, wx = x * step - half, wz = z * step - half
      field[i] = model(wx, wz)
      vertices.set([wx, field[i], wz], i * 3)
      if (x + 1 < resolution && z + 1 < resolution) {
        const k = (z * (resolution - 1) + x) * 6
        indices.set([i, i + resolution, i + 1, i + 1, i + resolution, i + resolution + 1], k)
      }
    }
  }
  const body = physics.createRigidBody(RAPIER.RigidBodyDesc.fixed())
  physics.createCollider(RAPIER.ColliderDesc.trimesh(vertices, indices), body)
  for (const side of [-1, 1]) {
    physics.createCollider(RAPIER.ColliderDesc.cuboid(0.5, 155, half + 1).setTranslation(side * half, 20, 0), body)
    physics.createCollider(RAPIER.ColliderDesc.cuboid(half + 1, 155, 0.5).setTranslation(0, 20, side * half), body)
  }
  const sample = (x: number, z: number) => field[clamp(z, 0, resolution - 1) * resolution + clamp(x, 0, resolution - 1)]
  const color = new T.Color(), normal = new T.Vector3()
  const sections: T.BufferGeometry[] = []
  for (let tz = 0; tz < tiles; tz++) {
    for (let tx = 0; tx < tiles; tx++) {
      const geometry = new T.PlaneGeometry(size / tiles, size / tiles, subdivisions, subdivisions)
      geometry.rotateX(-Math.PI / 2)
      const positions = geometry.attributes.position, normals = geometry.attributes.normal, uv = geometry.attributes.uv
      const colors = new Float32Array(positions.count * 3)
      for (let i = 0; i < positions.count; i++) {
        const ix = tx * subdivisions + i % (subdivisions + 1)
        const iz = tz * subdivisions + Math.floor(i / (subdivisions + 1))
        const x = ix * step - half, z = iz * step - half, y = sample(ix, iz)
        const gx = (sample(ix + 1, iz) - sample(ix - 1, iz)) / (2 * step)
        const gz = (sample(ix, iz + 1) - sample(ix, iz - 1)) / (2 * step)
        normal.set(-gx, 1, -gz).normalize()
        positions.setXYZ(i, x, y, z)
        normals.setXYZ(i, normal.x, normal.y, normal.z)
        uv.setXY(i, x, -z)
        paint(x, y, z, Math.hypot(gx, gz), color)
        color.toArray(colors, i * 3)
      }
      geometry.setAttribute('color', new T.BufferAttribute(colors, 3))
      sections.push(geometry)
    }
  }
  const ground = new T.Mesh(mergeGeometries(sections), material)
  for (const section of sections) section.dispose()
  ground.receiveShadow = true
  parent.add(ground)

  // Reduce only the geometry submitted to the shadow camera.
  const cuts = Math.ceil((resolution - 1) / 2) + 1
  const positions = new Float32Array(cuts * cuts * 3)
  const faces = new Uint32Array((cuts - 1) ** 2 * 6)
  for (let z = 0; z < cuts; z++) for (let x = 0; x < cuts; x++) {
    const i = z * cuts + x
    const sx = Math.min(x * 2, resolution - 1), sz = Math.min(z * 2, resolution - 1)
    positions.set([sx * step - half, sample(sx, sz) - .11, sz * step - half], i * 3)
    if (x < cuts - 1 && z < cuts - 1) faces.set([i, i + cuts, i + 1, i + 1, i + cuts, i + cuts + 1], (z * (cuts - 1) + x) * 6)
  }
  const caster = new T.BufferGeometry()
  caster.setAttribute('position', new T.BufferAttribute(positions, 3))
  caster.setIndex(new T.BufferAttribute(faces, 1))
  caster.computeVertexNormals()
  const hull = new T.Mesh(caster, new T.MeshBasicMaterial())
  hull.castShadow = true
  hull.layers.set(MAP_SHADOW_LAYER)
  parent.add(hull)

  return {
    dispose() { physics.removeRigidBody(body) },
    height(x: number, z: number) {
      const u = clamp((x + half) / step, 0, resolution - 1.0001)
      const v = clamp((z + half) / step, 0, resolution - 1.0001)
      const ix = Math.floor(u), iz = Math.floor(v), fx = u - ix, fz = v - iz
      if (fx + fz <= 1) {
        const a = sample(ix, iz)
        return a + (sample(ix + 1, iz) - a) * fx + (sample(ix, iz + 1) - a) * fz
      }
      const b = sample(ix + 1, iz + 1)
      return b + (sample(ix, iz + 1) - b) * (1 - fx) + (sample(ix + 1, iz) - b) * (1 - fz)
    },
  }
}

