import assert from 'node:assert/strict'
import test from 'node:test'
import { Bone, BufferAttribute, Matrix4, Mesh, Object3D, SkinnedMesh, Vector3 } from 'three'
import { buildTraveler } from '../src/actors/traveler-procedural'
import { TravelerBatch } from '../src/actors/traveler-batch'
import { TravelerFabric } from '../src/actors/fabric'
import { buildTravelerWeapon } from '../src/actors/weapon-model'

function makeRig() {
  const { scene } = buildTraveler()
  const { katana, saya } = buildTravelerWeapon(1.7)
  scene.getObjectByName('Weapon')!.add(katana)
  scene.getObjectByName('Sheath')!.add(saya)
  const nodes: Record<string,Object3D> = {}
  scene.traverse(node => { nodes[node.name] = node })
  return { scene, nodes }
}

test('the body is one closed, consistently wound surface with normalized GPU skin weights', () => {
  const { nodes } = makeRig()
  const { TravelerBody: mesh } = nodes
  assert.ok(mesh instanceof SkinnedMesh)
  assert.ok(mesh.skeleton.bones.every(node => node instanceof Bone))
  const { position, skinWeight, skinIndex } = mesh.geometry.attributes
  const index = mesh.geometry.index!
  const edges = new Map<string,[number,number]>()
  const links = Array.from({ length: position.count }, () => [] as number[])
  let blended = 0
  for (let i = 0; i < position.count; i++) {
    const mix = [0,1,2,3].map(j => skinWeight.getComponent(i,j))
    assert.ok(Math.abs(mix.reduce((a,b) => a+b,0) - 1) < 1e-6)
    assert.ok(mix.every((weight,j) => weight >= 0 && skinIndex.getComponent(i,j) < mesh.skeleton.bones.length))
    if (mix[1] > .1) blended++
  }
  for (let i = 0; i < index.count; i += 3) for (let j = 0; j < 3; j++) {
    const a = index.getX(i+j), b = index.getX(i+(j+1)%3)
    assert.notEqual(a,b)
    const key = [Math.min(a,b),Math.max(a,b)].join(':')
    const stats = edges.get(key) ?? [0,0]
    stats[0]++; stats[1] += a < b ? 1 : -1
    edges.set(key, stats)
    links[a].push(b)
  }
  const visit = new Set([0]), pending = [0]
  for (let i = 0; i < pending.length; i++) for (const b of links[pending[i]]) {
    if (visit.has(b)) continue
    visit.add(b); pending.push(b)
  }
  assert.equal(visit.size, position.count, 'the surface has no disconnected pieces')
  assert.ok([...edges.values()].every(([faces, winding]) => faces === 2 && winding === 0))
  assert.equal(position.count - edges.size + index.count/3, 2)
  assert.ok(blended > 600, 'the joints are blended across many mesh vertices')
})

test('the body and drapery render as SkinnedMeshes alongside the existing weapon packets', t => {
  const { scene } = makeRig()
  const batch = new TravelerBatch(scene,scene)
  const meshes = batch.display.children as Mesh[]
  const triangles = meshes.reduce((total,mesh) => total + mesh.geometry.index!.count/3,0)
  assert.deepEqual(meshes.filter(mesh => mesh instanceof SkinnedMesh).map(mesh => mesh.name).sort(),
    ['CapeOuter','ScarfSilk','TravelerBody'])
  assert.ok(meshes.length <= 6 && triangles <= 18000)
  t.diagnostic(meshes.length+' draws, '+triangles+' triangles')
  batch.dispose()
})

type Face = { points: Vector3[]; minX: number; maxX: number; minY: number; maxY: number }
const cell = (v: number) => Math.floor(v / .12)
const at = (x: number, y: number) => x * 1024 + y

function faces(mesh: Mesh, frame: Matrix4) {
  mesh.updateMatrixWorld(true)
  const matrix = new Matrix4().multiplyMatrices(frame,mesh.matrixWorld)
  const index = mesh.geometry.index!
  const positions = mesh.geometry.attributes.position as BufferAttribute
  const vertices = Array.from({ length: positions.count }, (_,i) => mesh.getVertexPosition(i,new Vector3()).applyMatrix4(matrix))
  const result: Face[] = []
  for (let i = 0; i < index.count; i += 3) {
    const a = vertices[index.getX(i)], b = vertices[index.getX(i+1)], c = vertices[index.getX(i+2)]
    result.push({ points:[a,b,c], minX:Math.min(a.x,b.x,c.x), maxX:Math.max(a.x,b.x,c.x),
      minY:Math.min(a.y,b.y,c.y), maxY:Math.max(a.y,b.y,c.y) })
  }
  return result
}

function behind(cloth: Face[], foreground: Face[], eitherSide = false) {
  const grid = new Map<number, Face[]>()
  for (const face of foreground) for (let x = cell(face.minX); x <= cell(face.maxX); x++)
    for (let y = cell(face.minY); y <= cell(face.maxY); y++) {
      const key = at(x,y), bin = grid.get(key)
      if (bin) bin.push(face)
      else grid.set(key,[face])
    }
  let gap = Infinity, overlaps = 0
  for (const flap of cloth) {
    const seen = new Set<Face>()
    for (let x = cell(flap.minX); x <= cell(flap.maxX); x++) for (let y = cell(flap.minY); y <= cell(flap.maxY); y++) {
      for (const part of grid.get(at(x,y)) ?? []) {
        if (seen.has(part)) continue
        seen.add(part)
        if (flap.minX > part.maxX || flap.maxX < part.minX || flap.minY > part.maxY || flap.maxY < part.minY) continue
        const [a,b,c] = part.points
        const ux = b.x-a.x, uy = b.y-a.y, vx = c.x-a.x, vy = c.y-a.y
        const determinant = ux*vy-uy*vx
        if (Math.abs(determinant) < 1e-9) continue
        // Clip a cloth triangle to the projected silhouette of the other
        // triangle. The smallest separation is at one of the polygon corners.
        let polygon = flap.points
        for (let i = 0; i < 3 && polygon.length; i++) {
          const first = part.points[i], last = part.points[(i+1)%3]
          const side = (p: Vector3) => Math.sign(determinant) * ((last.x-first.x)*(p.y-first.y)-(last.y-first.y)*(p.x-first.x))
          const clipped: Vector3[] = []
          for (let j = 0; j < polygon.length; j++) {
            const p = polygon[j], q = polygon[(j+1)%polygon.length]
            const dp = side(p), dq = side(q)
            if (dp >= 0) clipped.push(p)
            if ((dp >= 0) !== (dq >= 0)) clipped.push(p.clone().lerp(q,dp/(dp-dq)))
          }
          polygon = clipped
        }
        if (!polygon.length) continue
        let min = Infinity, max = -Infinity
        for (const p of polygon) {
          const dx = p.x-a.x, dy = p.y-a.y
          const s = (dx*vy-dy*vx)/determinant, t = (ux*dy-uy*dx)/determinant
          const depth = a.z + s*(b.z-a.z) + t*(c.z-a.z) - p.z
          min = Math.min(min,depth)
          max = Math.max(max,depth)
          overlaps++
        }
        gap = Math.min(gap,eitherSide ? Math.max(min,-max,0) : min)
      }
    }
  }
  return { gap, overlaps }
}

test('the skinned strips clear the posed body, real saya geometry and each other', t => {
  const { scene, nodes:n } = makeRig()
  const cloth = new TravelerFabric(n)
  const cape = n.CapeOuter as SkinnedMesh, scarf = n.ScarfSilk as SkinnedMesh
  const body = n.TravelerBody as SkinnedMesh
  const saya = ['SayaShell','SayaFittings'].map(name => n[name] as Mesh)
  const local = new Matrix4(), hem = new Vector3(), origin = new Vector3()
  const mantleSeam = new Vector3(), scarfSeam = new Vector3()
  let capeGap = Infinity, sayaGap = Infinity, scarfGap = Infinity, displacement = 0, overlaps = 0
  for (let i = 0; i <= 192; i++) {
    const time = i/60, speed = Math.max(0,Math.sin(time*2.6)), strike = Math.sin(time*8.2)*speed
    const pull = Math.max(0,Math.sin(time*4.7-1.4))**2.5
    const fall = Math.max(0,Math.min(1,(time-2.7)*3))
    n.Root.rotation.y = Math.sin(time*1.9)*1.55
    n.Pelvis.position.y = .865-.08*speed-.33*fall
    n.Pelvis.rotation.set(.08*speed,.36*strike,.17*strike)
    n.Chest.rotation.set(.14*speed+.62*fall,-.41*strike,.10*strike)
    n.ThighR.rotation.x = strike*.97-.80*fall
    n.ThighL.rotation.x = -strike*.97-.7*fall
    n.ShinR.rotation.x = Math.max(0,-strike)+1.2*fall
    n.ShinL.rotation.x = Math.max(0,strike)+1.2*fall
    n.ArmR.rotation.set(strike,-.72*pull,-.5*pull)
    n.ArmL.rotation.set(-strike,.42*pull,.4*pull)
    n.ForeR.rotation.x = -.65-.8*pull
    n.ForeL.rotation.x = -.65-.8*pull
    n.Sheath.position.set(.246+.264*pull,.082+.085*pull,.012-.675*pull)
    n.Sheath.quaternion.setFromUnitVectors(new Vector3(0,1,0),new Vector3(-.13-.224*pull,.48-.272*pull,.87+.042*pull).normalize())
    cloth.update(1/60,speed*9.4,strike,0,0,strike,n.Root.rotation.y,0,0,fall)
    cloth.present()
    scene.updateMatrixWorld(true)
    cape.getVertexPosition(cape.geometry.attributes.position.count-13,hem)
    if (i === 0) origin.copy(hem)
    displacement = Math.max(displacement,hem.distanceTo(origin))
    const intoCape = local.copy(n.Cape.matrixWorld).invert()
    cape.getVertexPosition(Math.floor(cape.userData.gridWidth/2),mantleSeam)
      .applyMatrix4(cape.matrixWorld).applyMatrix4(intoCape)
    for (let k = 0; k < scarf.userData.gridWidth; k++) {
      scarf.getVertexPosition(k,scarfSeam).applyMatrix4(scarf.matrixWorld).applyMatrix4(intoCape)
      assert.ok(Math.abs(mantleSeam.y-scarfSeam.y) < 1e-6)
      assert.ok(Math.abs(mantleSeam.z-scarfSeam.z-.014) < 1e-6,
        'the sewn edge must stay on the mantle during a setback')
    }
    if (i % 6 !== 0) continue
    const outer = faces(cape,local), ribbon = faces(scarf,local)
    const actor = behind(outer.concat(ribbon),faces(body,local))
    const weapon = behind(outer.concat(ribbon),saya.flatMap(mesh => faces(mesh,local)),true)
    const layers = behind(ribbon,outer)
    capeGap = Math.min(capeGap,actor.gap)
    sayaGap = Math.min(sayaGap,weapon.gap)
    scarfGap = Math.min(scarfGap,layers.gap)
    overlaps += actor.overlaps + weapon.overlaps + layers.overlaps
  }
  cloth.dispose()
  assert.ok(overlaps > 1000)
  assert.ok(capeGap > .010 && sayaGap > .010 && scarfGap > .010,
    JSON.stringify({ body:capeGap, saya:sayaGap, scarf:scarfGap }))
  assert.ok(displacement > .10)
  t.diagnostic(JSON.stringify({ checkedOverlaps:overlaps, body:capeGap, saya:sayaGap, scarf:scarfGap, displacement }))
})
