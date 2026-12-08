import { Group, Matrix4, Mesh, type Object3D } from 'three'
import type { Rig } from '../actors/rig'

export class FirstPersonRig {
  readonly root = new Group()
  private parts = new Map<Mesh, { copy: Mesh; weapon: boolean }>()
  private worldToBody = new Matrix4()

  constructor(private hero: Rig) {
    this.root.name = 'first-person-rig'
    this.root.position.set(0.035, -0.90, -0.36)
    this.root.rotation.y = Math.PI
    this.root.scale.setScalar(0.57)
    this.root.visible = false

    const add = (object: Object3D, weapon: boolean) => {
      if (!(object instanceof Mesh) || this.parts.has(object)) return
      const copy = object.clone(false)
      copy.morphTargetInfluences = object.morphTargetInfluences
      copy.matrixAutoUpdate = false
      copy.castShadow = false
      copy.layers.enable(0)
      this.root.add(copy)
      this.parts.set(object, { copy, weapon })
    }
    hero.nodes.Weapon?.traverse((part) => add(part, true))
    for (const name of ['ForeR', 'ForeL'])
      hero.nodes[name]?.traverse((part) => add(part, false))
  }

  update(visible: boolean) {
    this.root.visible = visible
    if (!visible) return
    this.hero.root.updateMatrixWorld(true)
    this.worldToBody.copy(this.hero.root.matrixWorld).invert()
    const armed = this.hero.carry.state !== 'sheathed'
    for (const [source, { copy, weapon }] of this.parts) {
      copy.visible = source.visible && (!weapon || armed)
      copy.matrix.multiplyMatrices(this.worldToBody, source.matrixWorld)
      copy.matrixWorldNeedsUpdate = true
    }
  }
}
