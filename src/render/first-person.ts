import { Bone, BufferGeometry, Group, Matrix4, Mesh, Skeleton, SkinnedMesh, type Object3D } from 'three'
import type { Rig } from '../actors/rig'
import { TravelerBatch } from '../actors/traveler-batch'

export class FirstPersonRig {
  readonly root = new Group()
  private readonly parts: { source: Mesh; copy: Mesh }[] = []
  private worldToBody = new Matrix4()
  private batch: TravelerBatch
  private readonly source: SkinnedMesh
  private readonly bones: Bone[]
  private readonly shoulders: boolean[]

  constructor(private hero: Rig) {
    this.root.name = 'first-person-rig'
    this.root.position.set(0.035, -0.90, -0.36)
    this.root.rotation.y = Math.PI
    this.root.scale.setScalar(0.57)
    this.root.visible = false

    const copyPart = (part: Object3D) => {
      if (!(part instanceof Mesh)) return
      const copy = part.clone(false)
      copy.morphTargetInfluences = part.morphTargetInfluences
      copy.matrixAutoUpdate = false
      copy.castShadow = false
      copy.layers.enable(0)
      this.root.add(copy)
      this.parts.push({ source: part, copy })
    }
    hero.nodes.Weapon.traverse(copyPart)
    hero.nodes.OffhandWeapon?.traverse(copyPart)

    this.source = hero.nodes.TravelerBody as SkinnedMesh
    // The eye view only needs a different index list. Both views can share the
    // immutable position, normal, finish and skin buffers on the GPU.
    const full = this.source.geometry, geometry = new BufferGeometry()
    for (const name of Object.keys(full.attributes)) geometry.setAttribute(name, full.attributes[name])
    const sleeve = full.attributes.sleeve, index = full.index!
    const triangles: number[] = []
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i), b = index.getX(i+1), c = index.getX(i+2)
      if (Math.min(sleeve.getX(a), sleeve.getX(b), sleeve.getX(c)) > .52) triangles.push(a,b,c)
    }
    geometry.setIndex(triangles)
    const sleeves = new SkinnedMesh(geometry, this.source.material)
    sleeves.name = 'TravelerViewSleeves'
    sleeves.frustumCulled = false
    this.shoulders=this.source.skeleton.bones.map(b=>/^(Arm|Clav)[LR]$/.test(b.name))
    this.bones = this.source.skeleton.bones.map(source => {
      const bone = new Bone()
      bone.name = source.name + 'View'
      bone.matrixAutoUpdate = false
      this.root.add(bone)
      return bone
    })
    this.root.add(sleeves)
    sleeves.bind(new Skeleton(this.bones, this.source.skeleton.boneInverses), this.source.bindMatrix)
    this.batch = new TravelerBatch(this.root, this.root)
  }

  dispose() {
    this.root.removeFromParent()
    const sleeve=this.root.getObjectByName('TravelerViewSleeves') as SkinnedMesh | undefined
    sleeve?.skeleton.dispose()
    sleeve?.geometry.dispose()
    this.batch.dispose()
  }
  update(visible: boolean) {
    this.root.visible = visible
    if (!visible) return
    this.hero.root.updateMatrixWorld(true)
    this.worldToBody.copy(this.hero.root.matrixWorld).invert()
    const armed = this.hero.carry.state !== 'sheathed'
    for (let i = 0; i < this.parts.length; i++) {
      const { source, copy } = this.parts[i]
      copy.visible = source.visible && armed
      copy.matrix.multiplyMatrices(this.worldToBody, source.matrixWorld)
      copy.matrixWorldNeedsUpdate = true
    }
    for (let i = 0; i < this.bones.length; i++) {
      const bone = this.bones[i]
      bone.matrix.multiplyMatrices(this.worldToBody, this.source.skeleton.bones[i].matrixWorld)
      // Pull the open armholes behind the near plane of the view rig.
      // Leave wrist, finger, forearm and equipment transforms untouched.
      if (this.shoulders[i]) {
        bone.matrix.elements[14]-=.76
        bone.matrix.elements[13]-=.24
      }
      bone.matrixWorldNeedsUpdate = true
    }
    this.batch.sync()
  }
}
