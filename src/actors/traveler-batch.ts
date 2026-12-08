import {
  BufferAttribute, BufferGeometry, DynamicDrawUsage, Group, Matrix3, Matrix4, Mesh,
  SkinnedMesh, Sphere, Vector3, type Material, type Object3D,
} from 'three'

type Part = { mesh:Mesh; vertex:number; count:number }
type Packet = { mesh:Mesh; parts:Part[] }

// The transform hierarchy remains available to IK, the bore, cloth and V.
// Render packets share UVs and indices, and stream only posed vertices.
export class TravelerBatch {
  readonly display=new Group()
  private packets: Packet[] = []
  private inverse=new Matrix4()
  private transform=new Matrix4()
  private normalFrame=new Matrix3()
  private point=new Vector3()
  private normal=new Vector3()

  constructor(private root:Object3D, source:Object3D) {
    const buckets=new Map<Material,Mesh[]>()
    const skins: SkinnedMesh[] = []
    source.traverse(node=>{
      if (node instanceof SkinnedMesh) {
        skins.push(node)
        return
      }
      if(!(node instanceof Mesh) || Array.isArray(node.material)) return
      const bucket=buckets.get(node.material)
      if(bucket) bucket.push(node)
      else buckets.set(node.material,[node])
    })
    const world = root!==source
    this.display.name='TravelerDrawPackets'
    root.add(this.display)
    for (const skin of skins) this.display.attach(skin)
    for(const [material,meshes] of buckets){
      let vertices=0
      const parts=meshes.map(mesh=>{
        const count=mesh.geometry.attributes.position.count
        const part={mesh,vertex:vertices,count}
        vertices+=count
        return part
      })
      const verticesBuffer=new BufferGeometry()
      const uv=new Float32Array(vertices*2)
      const indices:number[]=[]
      for(const {mesh,vertex,count} of parts){
        const src=mesh.geometry, tex=src.attributes.uv
        for(let i=0;i<count;i++){
          uv[2*(vertex+i)]=tex.getX(i)
          uv[2*(vertex+i)+1]=tex.getY(i)
        }
        if(src.index) {
          for(let i=0;i<src.index.count;i++) indices.push(vertex+src.index.getX(i))
        } else {
          for(let i=0;i<count;i++) indices.push(vertex+i)
        }
        mesh.layers.disable(0)
      }
      verticesBuffer.setAttribute('position',new BufferAttribute(new Float32Array(vertices*3),3).setUsage(DynamicDrawUsage))
      verticesBuffer.setAttribute('normal',new BufferAttribute(new Float32Array(vertices*3),3).setUsage(DynamicDrawUsage))
      verticesBuffer.setAttribute('uv',new BufferAttribute(uv,2))
      verticesBuffer.setIndex(indices)
      verticesBuffer.boundingSphere=new Sphere(new Vector3(0,1,0),2.8)
      const mesh=new Mesh(verticesBuffer,material)
      mesh.name=material.name
      mesh.receiveShadow=true
      mesh.castShadow=world && material.name === 'Traveler sword fittings'
      this.display.add(mesh)
      this.packets.push({mesh,parts})
    }
  }

  sync() {
    if(!this.root.visible)return
    this.root.updateWorldMatrix(true,true)
    this.inverse.copy(this.root.matrixWorld).invert()
    for(const {mesh,parts} of this.packets){
      const position=mesh.geometry.attributes.position, normals=mesh.geometry.attributes.normal
      for(const part of parts){
        const source=part.mesh
        const src=source.geometry.attributes
        const morph=source.geometry.morphAttributes
        this.transform.multiplyMatrices(this.inverse,source.matrixWorld)
        this.normalFrame.getNormalMatrix(this.transform)
        for(let i=0;i<part.count;i++){
          const slot=part.vertex+i
          if(!source.visible){
            position.setXYZ(slot,0,-2,0)
            normals.setXYZ(slot,0,1,0)
            continue
          }
          const p=this.point.fromBufferAttribute(src.position,i)
          const n=this.normal.fromBufferAttribute(src.normal,i)
          for(let k=0;k<(source.morphTargetInfluences?.length??0);k++){
            const weight=source.morphTargetInfluences![k]
            const shape=morph.position![k], normal=morph.normal![k]
            p.x+=(shape.getX(i)-src.position.getX(i))*weight
            p.y+=(shape.getY(i)-src.position.getY(i))*weight
            p.z+=(shape.getZ(i)-src.position.getZ(i))*weight
            n.x+=(normal.getX(i)-src.normal.getX(i))*weight
            n.y+=(normal.getY(i)-src.normal.getY(i))*weight
            n.z+=(normal.getZ(i)-src.normal.getZ(i))*weight
          }
          p.applyMatrix4(this.transform)
          n.applyNormalMatrix(this.normalFrame)
          position.setXYZ(slot,p.x,p.y,p.z)
          normals.setXYZ(slot,n.x,n.y,n.z)
        }
      }
      position.needsUpdate=true
      normals.needsUpdate=true
    }
  }

  dispose(){
    for(const {mesh} of this.packets)mesh.geometry.dispose()
    this.display.removeFromParent()
  }
}

