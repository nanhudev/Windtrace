import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { BufferGeometry, Float32BufferAttribute, Mesh, Object3D, Ray, Triangle, Vector3 } from 'three'
import { sayaClothEnvelope, TravelerFabric } from '../src/actors/fabric'

type Asset = {
  nodes: { name: string; translation: [number,number,number]; children?: number[]; mesh?: number }[]
  meshes: { primitives: { attributes: { POSITION: number; NORMAL: number }; indices: number; material: number }[] }[]
  bufferViews: { byteOffset: number }[]
  accessors: { bufferView: number; count: number; componentType: number }[]
  materials: { extensions?: { KHR_materials_sheen: unknown }; normalTexture: {index:number} }[]
  images: { bufferView: number }[]
  textures: { source: number }[]
}

const glb = readFileSync(new URL('../public/assets/traveler.glb', import.meta.url))
const jsonLength = glb.readUInt32LE(12)
const doc = JSON.parse(glb.toString('utf8', 20, 20 + jsonLength)) as Asset
const bytesAt = (view: number) => 28 + jsonLength + doc.bufferViews[view].byteOffset
const vectors = (index: number) => {
  const a = doc.accessors[index], start = bytesAt(a.bufferView)
  return new Float32BufferAttribute(Array.from({ length: a.count * 3 }, (_, i) => glb.readFloatLE(start + i * 4)), 3)
}
const indexes = (index: number) => {
  const a = doc.accessors[index], start = bytesAt(a.bufferView)
  assert.equal(a.componentType, 5123)
  return Array.from({ length: a.count }, (_, i) => glb.readUInt16LE(start + i * 2))
}

const clothNames = ['CapeOuter', 'CapeLining', 'ShoulderMantle', 'ScarfSilk']
function makeRig() {
  const nodes: Record<string, Object3D> = {}
  const all = doc.nodes.map(asset => {
    let node: Object3D = new Object3D()
    if (clothNames.includes(asset.name)) {
      const [part] = doc.meshes[asset.mesh!].primitives
      const geo = new BufferGeometry()
      geo.setAttribute('position', vectors(part.attributes.POSITION))
      geo.setAttribute('normal', vectors(part.attributes.NORMAL))
      geo.setIndex(indexes(part.indices))
      node = new Mesh(geo)
    }
    node.name = asset.name
    node.position.fromArray(asset.translation)
    nodes[asset.name] = node
    return node
  })
  doc.nodes.forEach((n,i) => n.children?.forEach(k => all[i].add(all[k])))
  return nodes
}

test('the shipped mantle has a high-resolution two-layer mesh and physical brocade maps', () => {
  const surfaces = clothNames.slice(0,2).map(name => {
    const node = doc.nodes.find(n => n.name === name)!
    return doc.meshes[node.mesh!].primitives[0]
  })
  for (const skin of surfaces) {
    assert.equal(doc.accessors[skin.attributes.POSITION].count, 65 * 29)
    assert.ok(doc.materials[skin.material].extensions?.KHR_materials_sheen)
  }
  const mat = doc.materials[surfaces[0].material]
  const png = bytesAt(doc.images[doc.textures[mat.normalTexture.index].source].bufferView)
  assert.equal(glb.readUInt32BE(png + 16),1024)
  assert.equal(glb.readUInt32BE(png + 20),1024)
})

const point = new Vector3(), nearest = new Vector3(), normal = new Vector3(), ray = new Ray()
const tri = new Triangle()
const along = new Vector3(), edge = new Vector3(), from = new Vector3()
const clamp = (t:number) => Math.max(0, Math.min(t,1))

function edgeDistanceSq(a: Vector3, b: Vector3, p: Vector3, q: Vector3) {
  along.subVectors(b,a)
  edge.subVectors(q,p)
  from.subVectors(a,p)
  const aa=along.lengthSq(), ee=edge.lengthSq(), ae=along.dot(edge)
  const af=along.dot(from), ef=edge.dot(from), determinant=aa*ee-ae*ae
  if (ee < 1e-12) return from.addScaledVector(along,clamp(-af/aa)).lengthSq()
  const s=clamp(determinant>1e-12 ? (ae*ef-af*ee)/determinant : 0)
  const t=clamp((ae*s+ef)/ee)
  const bounded=clamp((ae*t-af)/aa)
  return from.addScaledVector(along,bounded).addScaledVector(edge,-t).lengthSq()
}

function capsuleClearance(a: Vector3, b: Vector3, radius: number) {
  ray.set(a, normal.subVectors(b,a).normalize())
  if (ray.intersectTriangle(tri.a, tri.b, tri.c, false, point) && point.distanceToSquared(a) <= a.distanceToSquared(b))
    return -radius
  return Math.sqrt(Math.min(
    tri.closestPointToPoint(a,nearest).distanceToSquared(a),
    tri.closestPointToPoint(b,nearest).distanceToSquared(b),
    edgeDistanceSq(a,b,tri.a,tri.b),
    edgeDistanceSq(a,b,tri.b,tri.c),
    edgeDistanceSq(a,b,tri.c,tri.a),
  )) - radius
}

test('moving cape and lining stay outside the actual saya envelope throughout compound poses', t => {
  const n = makeRig(), fabric = new TravelerFabric(n), axis = new Vector3(0,1,0), tilt = new Vector3()
  const panels = clothNames.map(name => {
    const mesh = n[name] as Mesh
    const pos = mesh.geometry.getAttribute('position')
    return { mesh, pos, rest: pos.clone(), local: Array.from({length:pos.count}, () => new Vector3()) }
  })
  const envelopes = sayaClothEnvelope.map(([a,b,r]) => [new Vector3(...a),new Vector3(...b),r] as const)
  let minimum=Infinity, worst='', hemRange=0
  for (let i=-1;i<192;i++) {
    const t=Math.max(0,i)/60, run=Math.max(0,Math.sin(t*2.6))
    const lift=Math.max(0,Math.sin((t-0.65)*5.2))*(t>0.65&&t<1.3?1:0)
    const pull=Math.pow(Math.max(0,Math.sin(t*4.7-1.4)),2.5)
    const swing=Math.sin(t*8.2)*run
    const death=clamp((t-2.7)*3)
    n.Root.position.set(Math.cos(t*1.4),lift*0.81,-run*1.4)
    n.Root.rotation.y=Math.sin(t*1.9)*1.55
    n.Pelvis.position.y=0.865-0.08*run-0.33*death
    n.Pelvis.rotation.set(0.08*run, 0.36*swing, 0.17*swing)
    n.Chest.rotation.set(0.14*run+0.62*death,-0.41*swing,0.10*swing)
    n.ThighR.rotation.x=swing*0.93-0.6*lift-0.8*death
    n.ThighL.rotation.x=-swing*0.93+0.23*lift-0.7*death
    n.ShinR.rotation.x=Math.max(0,-swing)+0.82*lift+1.22*death
    n.ShinL.rotation.x=Math.max(0,swing)+0.35*lift+1.22*death
    n.Sheath.position.set(0.246+0.264*pull,0.082+0.085*pull,0.012-0.675*pull)
    n.Sheath.quaternion.setFromUnitVectors(axis,tilt.set(-0.13-0.224*pull,0.48-0.272*pull,0.87+0.042*pull).normalize())
    n.Root.updateMatrixWorld(true)
    if (i>=0) fabric.update(1/60,run*9.4,swing,lift?2.5:0,t>1.26&&t<1.42?.12:0,swing,n.Root.rotation.y,
      n.Root.position.x,n.Root.position.z,death)
    fabric.present()
    for (const {mesh,pos,rest,local} of panels) {
      const matrix=n.Sheath.matrixWorld.clone().invert().multiply(mesh.matrixWorld)
      for (let j=0;j<pos.count;j++) local[j].fromBufferAttribute(pos,j).applyMatrix4(matrix)
      point.fromBufferAttribute(pos,pos.count-7)
      hemRange=Math.max(hemRange,point.distanceTo(nearest.fromBufferAttribute(rest,pos.count-7)))
      const index=mesh.geometry.index!
      for (let k=0;k<index.count;k+=3) {
        tri.set(local[index.getX(k)], local[index.getX(k+1)], local[index.getX(k+2)])
        const {a,b,c}=tri
        if (Math.min(a.x,b.x,c.x)>0.13||Math.max(a.x,b.x,c.x)<-0.06||
          Math.min(a.z,b.z,c.z)>0.07||Math.max(a.z,b.z,c.z)<-0.07||
          Math.max(a.y,b.y,c.y)<-1.56||Math.min(a.y,b.y,c.y)>0.18) continue
        for (const [start,end,radius] of envelopes) {
          const clearance=capsuleClearance(start,end,radius)
          if (clearance<minimum) {
            minimum=clearance
            worst=mesh.name+' step='+i+' triangle='+k/3+' r='+radius
          }
        }
      }
    }
  }
  fabric.dispose()
  assert.ok(hemRange>0.15,'moving fabric keeps visible inertia')
  assert.ok(minimum>=-0.001,`tightest saya clearance ${minimum.toFixed(4)} m (${worst})`)
  t.diagnostic(`193 compound poses including the initial frame, minimum saya clearance ${(minimum * 1000).toFixed(1)} mm, peak fabric displacement ${hemRange.toFixed(3)} m`)
})
