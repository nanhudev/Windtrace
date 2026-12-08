import { CylinderGeometry, Group, Matrix4, Mesh, Vector3, type Object3D } from 'three'
import type { Rig } from '../actors/rig'
import { poseJointFlex } from '../actors/traveler-skin'
import { TravelerBatch } from '../actors/traveler-batch'
import { tailorUV, travelerSurface } from '../actors/traveler-material'

const up = new Vector3(0,1,0)

export class FirstPersonRig {
  readonly root = new Group()
  private parts = new Map<Mesh, { copy: Mesh; weapon: boolean }>()
  private sleeves: { elbow:Object3D; shoulder:Vector3; mesh:Mesh }[] = []
  private worldToBody = new Matrix4()
  private joint = new Vector3()
  private reach = new Vector3()
  private batch: TravelerBatch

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
    hero.nodes.Weapon.traverse((part) => add(part, true))
    this.root.updateMatrix()
    const cameraToRig=this.root.matrix.clone().invert()
    const upperSleeve=new CylinderGeometry(.069,.092,1,14,3)
    const uv=upperSleeve.attributes.uv
    for(let i=0;i<uv.count;i++) uv.setXY(i,...tailorUV('hood',uv.getX(i),1-uv.getY(i)))
    for(const side of ['R','L']) {
      const elbow=hero.nodes['Fore'+side]
      elbow.traverse(part=>add(part,false))
      const mesh=new Mesh(upperSleeve,travelerSurface())
      mesh.name='ViewSleeve'+side
      const shoulder=new Vector3(side==='R'?.53:-.49,-.83,-.61).applyMatrix4(cameraToRig)
      this.root.add(mesh)
      this.sleeves.push({elbow,shoulder,mesh})
    }
    this.batch=new TravelerBatch(this.root,this.root)
  }

  update(visible: boolean) {
    this.root.visible = visible
    if (!visible) return
    this.hero.root.updateMatrixWorld(true)
    this.worldToBody.copy(this.hero.root.matrixWorld).invert()
    const armed = this.hero.carry.state !== 'sheathed'
    for (const [source, { copy, weapon }] of this.parts) {
      poseJointFlex(source)
      copy.visible = source.visible && (!weapon || armed)
      copy.matrix.multiplyMatrices(this.worldToBody, source.matrixWorld)
      copy.matrixWorldNeedsUpdate = true
    }
    for(const {elbow,shoulder,mesh} of this.sleeves) {
      elbow.getWorldPosition(this.joint).applyMatrix4(this.worldToBody)
      this.reach.subVectors(this.joint,shoulder)
      mesh.position.lerpVectors(shoulder,this.joint,.5)
      mesh.scale.y=this.reach.length()+.030
      mesh.quaternion.setFromUnitVectors(up,this.reach.normalize())
    }
    this.batch.sync()
  }
}

