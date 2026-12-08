import * as T from 'three'

export const landscapeShadowLayer = 3

type Selection = (volume: T.Frustum) => void

function patches(geometry: T.BufferGeometry, width: number) {
  const index = geometry.index
  const p = geometry.attributes.position
  const profile = geometry.attributes.terrainRelief
  const chunks = new Map<string, { indices: number[]; bounds: T.Box3 }>()
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3()
  const count = geometry.userData.skyFirst ?? index?.count ?? p.count
  for (let i=0;i<count;i+=3) {
    const va=index?.getX(i)??i, vb=index?.getX(i+1)??i+1, vc=index?.getX(i+2)??i+2
    a.fromBufferAttribute(p,va); b.fromBufferAttribute(p,vb); c.fromBufferAttribute(p,vc)
    const x=Math.floor((a.x+b.x+c.x)/(3*width)), z=Math.floor((a.z+b.z+c.z)/(3*width))
    const name=x+','+z+','+(profile?.getZ(va)??0)
    let cell=chunks.get(name)
    if(!cell) {
      cell={indices:[],bounds:new T.Box3()}
      chunks.set(name,cell)
    }
    cell.indices.push(va,vb,vc)
    cell.bounds.expandByPoint(a).expandByPoint(b).expandByPoint(c)
  }
  return Array.from(chunks.values(),({indices,bounds})=>({
    indices:Uint32Array.from(indices),bounds:bounds.expandByScalar(2),
  }))
}

export class WorldVisibility {
  private readonly selections: Selection[] = []
  private readonly frustum = new T.Frustum()
  private readonly projection = new T.Matrix4()
  private readonly lastPosition = new T.Vector3(Infinity,Infinity,Infinity)
  private readonly lastRotation = new T.Quaternion()
  private readonly lastLens = new T.Vector2(NaN, NaN)

  add(mesh: T.Mesh, patchSize: number, shadow?: WorldVisibility) {
    if (shadow && mesh.castShadow && mesh.parent) {
      // Shadow and camera have independent selections; trees behind the eye can cast ahead.
      const caster=mesh.clone()
      caster.geometry=mesh.geometry.clone()
      caster.name=mesh.name+' shadow'
      caster.layers.set(landscapeShadowLayer)
      mesh.parent.add(caster)
      mesh.castShadow=false
      shadow.add(caster, patchSize)
    }
    mesh.frustumCulled=false
    if(mesh instanceof T.InstancedMesh) {
      const pose=new T.Matrix4()
      const source=(mesh.instanceMatrix.array as Float32Array).slice()
      const colors=(mesh.instanceColor!.array as Float32Array).slice()
      const list=Array.from({length:mesh.count},(_,i)=>{
        pose.fromArray(source,i*16)
        return new T.Sphere(new T.Vector3().setFromMatrixPosition(pose),
          pose.getMaxScaleOnAxis()*1.35+1.7)
      })
      const matrices=mesh.instanceMatrix.array as Float32Array
      const tints=mesh.instanceColor!.array as Float32Array
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
      mesh.instanceColor!.setUsage(T.DynamicDrawUsage)
      this.selections.push(volume=>{
        let count=0
        for(let i=0;i<list.length;i++) {
          if(!volume.intersectsSphere(list[i])) continue
          for(let n=0;n<16;n++) matrices[count*16+n]=source[i*16+n]
          for(let n=0;n<3;n++) tints[count*3+n]=colors[i*3+n]
          count++
        }
        mesh.count=count
        mesh.visible=count>0
        mesh.instanceMatrix.needsUpdate=mesh.instanceColor!.needsUpdate=true
      })
      return
    }
    const geometry=mesh.geometry
    const pieces=patches(geometry,patchSize)
    const data=new Uint32Array(geometry.index?.count??geometry.attributes.position.count)
    const skyFirst=geometry.userData.skyFirst as number | undefined
    const sky=skyFirst === undefined ? undefined : (geometry.index!.array as Uint32Array).slice(skyFirst)
    const visible=new T.BufferAttribute(data,1).setUsage(T.DynamicDrawUsage)
    geometry.setIndex(visible)
    this.selections.push(volume=>{
      let count=0
      for(const {indices,bounds} of pieces) {
        if(!volume.intersectsBox(bounds)) continue
        data.set(indices,count)
        count+=indices.length
      }
      if (sky) { data.set(sky,count); count+=sky.length }
      geometry.setDrawRange(0,count)
      mesh.visible=count>0
      visible.clearUpdateRanges()
      if(count>0) {
        visible.addUpdateRange(0,count)
        visible.needsUpdate=true
      }
    })
  }

  select(volume: T.Frustum) {
    for (const select of this.selections) select(volume)
  }

  update(camera: T.Camera) {
    camera.updateMatrixWorld()
    const lens=camera.projectionMatrix.elements
    if(camera.position.distanceToSquared(this.lastPosition)<1 &&
      Math.abs(camera.quaternion.dot(this.lastRotation))>.9997 &&
      Math.abs(lens[0]-this.lastLens.x)<.01 && Math.abs(lens[5]-this.lastLens.y)<.01) return
    this.lastPosition.copy(camera.position)
    this.lastRotation.copy(camera.quaternion)
    this.lastLens.set(lens[0],lens[5])
    this.frustum.setFromProjectionMatrix(this.projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    this.select(this.frustum)
  }
}

// Far silhouettes share one opaque material. Batch their original geometry
// during rendering only, keeping all encounter objects and poses intact.
export class HorizonSilhouettes {
  private sources: T.Mesh[] = []
  private batch?: T.BatchedMesh
  private ids: number[] = []
  private readonly hidden: { mesh: T.Mesh; mask: number }[] = []

  constructor(private readonly scene: T.Scene, private readonly multiDraw: boolean) {}

  apply(roots: readonly T.Object3D[]) {
    if (!this.multiDraw) return
    const sources = roots.flatMap(root => {
      const model = root.getObjectByName('DistantSilhouette')
      return model instanceof T.Mesh ? [model] : []
    })
    if (sources.length !== this.sources.length || sources.some((mesh, i) => mesh !== this.sources[i]))
      this.rebuild(sources)
    const batch = this.batch
    if (!batch) return
    batch.visible = false
    this.sources.forEach((mesh, i) => {
      const visible = mesh.visible && !!mesh.parent?.visible && mesh.layers.isEnabled(0)
      batch.setVisibleAt(this.ids[i], visible)
      if (!visible) return
      mesh.updateWorldMatrix(true, false)
      batch.setMatrixAt(this.ids[i], mesh.matrixWorld)
      this.hidden.push({ mesh, mask: mesh.layers.mask })
      mesh.layers.disable(0)
      batch.visible = true
    })
  }

  restore() {
    for (const { mesh, mask } of this.hidden) mesh.layers.mask = mask
    this.hidden.length = 0
    if (this.batch) this.batch.visible = false
  }

  private rebuild(sources: T.Mesh[]) {
    this.batch?.removeFromParent()
    this.batch?.dispose()
    this.batch = undefined
    this.sources = sources
    if (!sources.length) return
    const materials = new Set(sources.map(mesh => mesh.material))
    const material = sources[0].material
    if (materials.size !== 1 || Array.isArray(material)) return
    const geometries = [...new Set(sources.map(mesh => mesh.geometry))]
    const size = geometries.reduce((total, geometry) => total + geometry.attributes.position.count, 0)
    const batch = new T.BatchedMesh(sources.length, size, 0, material)
    const ids = new Map(geometries.map(geometry => [geometry, batch.addGeometry(geometry)]))
    this.ids = sources.map(mesh => batch.addInstance(ids.get(mesh.geometry)!))
    batch.name = 'Horizon silhouettes'
    batch.receiveShadow = true
    batch.frustumCulled = false
    batch.sortObjects = false
    this.scene.add(batch)
    this.batch = batch
  }
}
