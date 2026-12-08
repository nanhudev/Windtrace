import { Bone, Group, Matrix4, Mesh, Skeleton, SkinnedMesh, type Object3D } from 'three'
import type { Rig } from '../actors/rig'
import { TravelerBatch } from '../actors/traveler-batch'

export class FirstPersonRig {
  readonly root = new Group()
  private parts = new Map<Mesh, Mesh>()
  private worldToBody = new Matrix4()
  private batch: TravelerBatch
  private readonly source: SkinnedMesh
  private readonly bones: Bone[]

  constructor(private hero: Rig) {
    this.root.name = 'first-person-rig'
    this.root.position.set(0.035, -0.90, -0.36)
    this.root.rotation.y = Math.PI
    this.root.scale.setScalar(0.57)
    this.root.visible = false

    hero.nodes.Weapon.traverse((part: Object3D) => {
      if (!(part instanceof Mesh)) return
      const copy = part.clone(false)
      copy.morphTargetInfluences = part.morphTargetInfluences
      copy.matrixAutoUpdate = false
      copy.castShadow = false
      copy.layers.enable(0)
      this.root.add(copy)
      this.parts.set(part, copy)
    })

    this.source = hero.nodes.TravelerBody as SkinnedMesh
    const geometry = this.source.geometry.clone()
    const sleeve = geometry.attributes.sleeve, index = geometry.index!
    const triangles: number[] = []
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i), b = index.getX(i+1), c = index.getX(i+2)
      if (Math.min(sleeve.getX(a), sleeve.getX(b), sleeve.getX(c)) > .52) triangles.push(a,b,c)
    }
    geometry.setIndex(triangles)
    const sleeves = new SkinnedMesh(geometry, this.source.material)
    sleeves.name = 'TravelerViewSleeves'
    sleeves.frustumCulled = false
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

  update(visible: boolean) {
    this.root.visible = visible
    if (!visible) return
    this.hero.root.updateMatrixWorld(true)
    this.worldToBody.copy(this.hero.root.matrixWorld).invert()
    const armed = this.hero.carry.state !== 'sheathed'
    for (const [source, copy] of this.parts) {
      copy.visible = source.visible && armed
      copy.matrix.multiplyMatrices(this.worldToBody, source.matrixWorld)
      copy.matrixWorldNeedsUpdate = true
    }
    for (let i = 0; i < this.bones.length; i++) {
      const bone = this.bones[i]
      bone.matrix.multiplyMatrices(this.worldToBody, this.source.skeleton.bones[i].matrixWorld)
      bone.matrixWorldNeedsUpdate = true
    }
    this.batch.sync()
  }
}
