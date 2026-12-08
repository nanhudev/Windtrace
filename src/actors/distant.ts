import * as T from 'three'
import { daylight } from '../render/daylight'
const cache = new Map<string, T.BufferGeometry>()
const mat = new T.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.87,
  side: T.DoubleSide,
})
daylight(mat, 'surface')
export function distantSilhouette(kind: string, root: T.Object3D) {
  let geo = cache.get(kind)
  if (!geo) {
    root.updateWorldMatrix(true, true)
    const inverse = root.matrixWorld.clone().invert(),
      matrix = new T.Matrix4(),
      normalMatrix = new T.Matrix3()
    const p: number[] = [],
      n: number[] = [],
      c: number[] = [],
      v = new T.Vector3()
    root.traverse((o) => {
      if (!(o instanceof T.Mesh)) return
      const g = o.geometry,
        pos = g.attributes.position,
        normal = g.attributes.normal,
        col = g.attributes.color
      const material = (
        Array.isArray(o.material) ? o.material[0] : o.material
      ) as T.MeshStandardMaterial
      matrix.multiplyMatrices(inverse, o.matrixWorld)
      normalMatrix.getNormalMatrix(matrix)
      const count = g.index?.count ?? pos.count
      for (let i = 0; i < count; i++) {
        const k = g.index ? g.index.getX(i) : i
        v.fromBufferAttribute(pos, k).applyMatrix4(matrix)
        p.push(v.x, v.y, v.z)
        v.fromBufferAttribute(normal, k).applyNormalMatrix(normalMatrix)
        n.push(v.x, v.y, v.z)
        const base = material.color
        c.push(
          base.r * (col ? col.getX(k) : 1),
          base.g * (col ? col.getY(k) : 1),
          base.b * (col ? col.getZ(k) : 1),
        )
      }
    })
    geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(p, 3))
    geo.setAttribute('normal', new T.Float32BufferAttribute(n, 3))
    geo.setAttribute('color', new T.Float32BufferAttribute(c, 3))
    geo.computeBoundingSphere()
    cache.set(kind, geo)
  }
  const mesh = new T.Mesh(geo, mat)
  mesh.name = 'DistantSilhouette'
  mesh.castShadow = mesh.receiveShadow = true
  mesh.visible = false
  root.add(mesh)
  return mesh
}
