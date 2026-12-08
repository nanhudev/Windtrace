import {
  Bone, BufferGeometry, Float32BufferAttribute, Group, Matrix4, Mesh, Skeleton, SkinnedMesh,
  Uint16BufferAttribute, type Material, type Object3D,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

type RigidPacket = { sources: Mesh[]; mesh: SkinnedMesh }

function join(geometries: BufferGeometry[]) {
  const geometry = mergeGeometries(geometries)
  if (!geometry) throw new Error('Traveler packet attributes must agree')
  return geometry
}

// Each strip was bound under a different attachment. Folding its bind matrix
// into the inverse bind of its bones reproduces its original GPU deformation
// exactly, including the ribbon vertices sewn to the first cape bone.
function joinDrapery(strips: SkinnedMesh[]) {
  const bones: Bone[] = [], inverses: Matrix4[] = []
  const geometries = strips.map(strip => {
    const geometry = strip.geometry.clone()
    const index = geometry.getAttribute('skinIndex')
    const offset = bones.length
    for (let i = 0; i < index.count; i++)
      for (let j = 0; j < 4; j++)
        index.setComponent(i, j, offset + index.getComponent(i, j))
    bones.push(...strip.skeleton.bones)
    for (const inverse of strip.skeleton.boneInverses)
      inverses.push(new Matrix4().multiplyMatrices(inverse, strip.bindMatrix))
    strip.layers.disable(0)
    return geometry
  })
  const mesh = new SkinnedMesh(join(geometries), strips[0].material)
  mesh.name = 'TravelerDrapery'
  mesh.bind(new Skeleton(bones, inverses), new Matrix4())
  mesh.frustumCulled = false
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

// Equipment vertices stay in their authored local coordinates. A rigid weight
// of one makes the GPU use the source mount, including during saya reparenting.
function joinEquipment(sources: Mesh[], material: Material, castShadow: boolean) {
  const geometries = sources.map((source, index) => {
    const geometry = new BufferGeometry().copy(source.geometry)
    const count = geometry.getAttribute('position').count
    const joints = new Uint16Array(count * 4), weights = new Float32Array(count * 4)
    for (let i = 0; i < count; i++) {
      joints[4 * i] = index
      weights[4 * i] = 1
    }
    geometry.setAttribute('skinIndex', new Uint16BufferAttribute(joints, 4))
    geometry.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4))
    source.layers.disable(0)
    return geometry
  })
  const mesh = new SkinnedMesh(join(geometries), material)
  mesh.name = material.name
  mesh.frustumCulled = false
  mesh.castShadow = castShadow
  mesh.receiveShadow = true
  const bones = sources.map(() => new Bone())
  mesh.bind(new Skeleton(bones, bones.map(() => new Matrix4())), new Matrix4())
  return { sources, mesh }
}

export class TravelerBatch {
  readonly display = new Group()
  private readonly equipment: RigidPacket[] = []
  private readonly owned: SkinnedMesh[] = []

  constructor(private readonly root: Object3D, source: Object3D) {
    const skins: SkinnedMesh[] = [], strips: SkinnedMesh[] = []
    const buckets = new Map<Material, Mesh[]>()
    source.traverse(node => {
      if (node instanceof SkinnedMesh) {
        if (node.name === 'CapeOuter' || node.name === 'ScarfSilk') strips.push(node)
        else skins.push(node)
      } else if (node instanceof Mesh && !Array.isArray(node.material) && !node.morphTargetInfluences) {
        const bucket = buckets.get(node.material)
        if (bucket) bucket.push(node)
        else buckets.set(node.material, [node])
      }
    })
    this.display.name = 'TravelerDrawPackets'
    root.add(this.display)
    for (const skin of skins) this.display.attach(skin)
    if (strips.length) {
      strips.sort((a, b) => a.name.localeCompare(b.name))
      this.owned.push(joinDrapery(strips))
    }
    for (const [material, sources] of buckets) {
      const packet = joinEquipment(sources, material, root !== source && sources.some(source => source.castShadow))
      this.equipment.push(packet)
      this.owned.push(packet.mesh)
    }
    for (const mesh of this.owned) this.display.add(mesh)
    this.sync()
  }

  sync() {
    if (!this.root.visible) return
    this.root.updateWorldMatrix(true, true)
    for (let i = 0; i < this.equipment.length; i++) {
      const { sources, mesh } = this.equipment[i]
      mesh.visible = false
      for (let j = 0; j < sources.length; j++) {
        const source = sources[j]
        let parent: Object3D | null = source
        while (parent && parent !== this.root && parent.visible) parent = parent.parent
        const frame = mesh.skeleton.bones[j].matrixWorld
        if (parent === this.root) {
          frame.copy(source.matrixWorld)
          mesh.visible = true
        } else frame.makeScale(0, 0, 0)
      }
    }
  }

  dispose() {
    for (const mesh of this.owned) {
      mesh.geometry.dispose()
      mesh.skeleton.dispose()
    }
    this.display.removeFromParent()
  }
}
