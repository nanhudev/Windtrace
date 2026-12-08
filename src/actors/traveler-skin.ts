import { Matrix3, Matrix4, Vector3, type Mesh, type Object3D } from 'three'

type Flex = {
  other: Object3D
  bind: Matrix4
  rest: Float32Array
  normals: Float32Array
  weights: Float32Array
}

const bindings = new WeakMap<Mesh, Flex>()
const pose = new Matrix4(), normalPose = new Matrix3()
const point = new Vector3(), bent = new Vector3()
const normal = new Vector3(), bentNormal = new Vector3()

// Each half of a sleeve shares the same weights with its neighbour along the
// seam. Render batches read the posed positions without adding a skin draw.
export function bindJointFlex(mesh: Mesh, other: Object3D, weight: (y: number) => number) {
  mesh.updateWorldMatrix(true, false)
  other.updateWorldMatrix(true, false)
  const { position, normal } = mesh.geometry.attributes
  bindings.set(mesh, {
    other,
    bind: other.matrixWorld.clone().invert().multiply(mesh.matrixWorld),
    rest: Float32Array.from(position.array),
    normals: Float32Array.from(normal.array),
    weights: Float32Array.from({ length: position.count }, (_, i) => weight(position.getY(i))),
  })
}

export function poseJointFlex(mesh: Mesh) {
  const flex = bindings.get(mesh)
  if (!flex) return
  const { position, normal: normals } = mesh.geometry.attributes
  pose.copy(mesh.matrixWorld).invert().multiply(flex.other.matrixWorld).multiply(flex.bind)
  normalPose.getNormalMatrix(pose)
  for (let i = 0; i < flex.weights.length; i++) {
    const weight = flex.weights[i]
    if (weight === 0) continue
    point.fromArray(flex.rest, 3 * i)
    bent.copy(point).applyMatrix4(pose)
    point.lerp(bent, weight)
    normal.fromArray(flex.normals, 3 * i)
    bentNormal.copy(normal).applyNormalMatrix(normalPose)
    normal.lerp(bentNormal, weight).normalize()
    position.setXYZ(i, point.x, point.y, point.z)
    normals.setXYZ(i, normal.x, normal.y, normal.z)
  }
}
