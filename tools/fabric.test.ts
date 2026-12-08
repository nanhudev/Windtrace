import assert from 'node:assert/strict'
import { buildTraveler, travelerPanels } from '../src/actors/traveler-procedural'
import { travelerSurface } from '../src/actors/traveler-material'
import { TravelerBatch } from '../src/actors/traveler-batch'
import { buildTravelerWeapon } from '../src/actors/weapon-model'
import test from 'node:test'
import { Mesh, Object3D, Ray, Triangle, Vector3 } from 'three'
import { sayaClothEnvelope, TravelerFabric } from '../src/actors/fabric'

const clothNames=['CapeOuter','CapeLining','ShoulderMantle','ScarfSilk']
function makeRig() {
  const {scene}=buildTraveler()
  const nodes: Record<string,Object3D>={}
  scene.traverse(node=>{ nodes[node.name]=node })
  return nodes
}

test('the generated traveler and held weapons meet the live model budget', () => {
  const {scene}=buildTraveler()
  const {katana,saya}=buildTravelerWeapon(1.7)
  scene.getObjectByName('Weapon')!.add(katana)
  scene.getObjectByName('Sheath')!.add(saya)
  const batch=new TravelerBatch(scene,scene)
  const meshes=batch.display.children as Mesh[]
  const triangles=meshes.reduce((total,{geometry})=>total+geometry.index!.count/3,0)
  assert.ok(meshes.length<=6, 'draw packets '+meshes.length)
  assert.ok(triangles<=18000, 'triangles '+triangles)
  assert.deepEqual(travelerSurface().normalMap?.image.width,2048)
  const cape=scene.getObjectByName('CapeOuter') as Mesh
  assert.equal(cape.geometry.attributes.position.count,(travelerPanels.cape[0]+1)*(travelerPanels.cape[1]+1))
})

test('tailored sleeves meet along a smooth seam through the elbow and knee poses', () => {
  const n = makeRig()
  const batch = new TravelerBatch(n.Scene, n.Scene)
  for (const [upper, lower] of [['ArmR','ForeR'],['ArmL','ForeL'],['ThighR','ShinR'],['ThighL','ShinL']]) {
    n[upper].rotation.set(.53,-.34,.29)
    n[lower].rotation.set(-1.51,.18,-.36)
    batch.sync()
    const a = (n[upper+'Tailoring'] as Mesh).geometry.attributes
    const b = (n[lower+'Tailoring'] as Mesh).geometry.attributes
    const p = new Vector3(), q = new Vector3()
    for (let i = 0; i <= 16; i++) {
      const end = a.position.count - 17 + i
      n[upper].localToWorld(p.fromBufferAttribute(a.position,end))
      n[lower].localToWorld(q.fromBufferAttribute(b.position,i))
      assert.ok(p.distanceTo(q)<1e-5, upper+' open seam')
      p.fromBufferAttribute(a.normal,end).transformDirection(n[upper].matrixWorld)
      q.fromBufferAttribute(b.normal,i).transformDirection(n[lower].matrixWorld)
      assert.ok(p.dot(q)>.999, upper+' shading break')
    }
  }
  batch.dispose()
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
  const capeParts=[n.CapeOuter,n.ShoulderMantle] as Mesh[]
  const scarf=n.ScarfSilk as Mesh
  const scarfPosition=scarf.geometry.getAttribute('position')
  const scarfSamples=Array.from({length:scarfPosition.count},()=>new Vector3())
  const contact=new Vector3(), fromBehind=new Vector3(0,0,1)
  let scarfGap=Infinity, overlaps=0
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
    const seam = (n.ScarfSilk as Mesh).geometry.attributes.position
    const knot = nearest.fromBufferAttribute(seam, travelerPanels.scarf[0] / 2)
    assert.ok(knot.distanceTo(n.ScarfKnot.position)<.013,'the knot caps the start of the scarf')
    if(i%4===0) {
      const intoCape=n.Cape.matrixWorld.clone().invert().multiply(scarf.matrixWorld)
      for(const [k,p] of scarfSamples.entries()) p.fromBufferAttribute(scarfPosition,k).applyMatrix4(intoCape)
      for(const mesh of capeParts) {
        const v=mesh.geometry.getAttribute('position'), index=mesh.geometry.index!
        for(let j=0;j<index.count;j+=3){
          tri.a.fromBufferAttribute(v,index.getX(j))
          tri.b.fromBufferAttribute(v,index.getX(j+1))
          tri.c.fromBufferAttribute(v,index.getX(j+2))
          const {a,b,c}=tri
          const x0=Math.min(a.x,b.x,c.x), x1=Math.max(a.x,b.x,c.x)
          const y0=Math.min(a.y,b.y,c.y), y1=Math.max(a.y,b.y,c.y)
          for(const p of scarfSamples){
            if(p.x<x0||p.x>x1||p.y<y0||p.y>y1)continue
            ray.origin.set(p.x,p.y,-4)
            ray.direction.copy(fromBehind)
            if(!ray.intersectTriangle(a,b,c,false,contact))continue
            scarfGap=Math.min(scarfGap,contact.z-p.z)
            overlaps++
          }
        }
      }
    }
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
  assert.ok(overlaps>500,'enough scarf samples lie over the moving cape')
  assert.ok(scarfGap>=.025,'scarf gap '+scarfGap+' m')
  t.diagnostic(overlaps+' overlaps sampled with '+(scarfGap*1000).toFixed(1)+' mm scarf clearance')
  assert.ok(hemRange>0.15,'moving fabric keeps visible inertia')
  assert.ok(minimum>=-0.001,`tightest saya clearance ${minimum.toFixed(4)} m (${worst})`)
  t.diagnostic(`193 compound poses including the initial frame, minimum saya clearance ${(minimum * 1000).toFixed(1)} mm, peak fabric displacement ${hemRange.toFixed(3)} m`)
})
