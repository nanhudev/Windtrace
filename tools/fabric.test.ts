import assert from 'node:assert/strict'
import test from 'node:test'
import { Bone, BoxGeometry, Matrix4, Mesh, Object3D, ShaderLib, SkinnedMesh, Triangle, Vector3, type BufferAttribute } from 'three'
import { behind, faces, freeTriangles } from './traveler-qa-clearance'
import { buildTraveler } from '../src/actors/traveler-procedural'
import { TravelerBatch } from '../src/actors/traveler-batch'
import { sheathSupports } from '../src/actors/cape-clearance'
import { TravelerFabric } from '../src/actors/fabric'
import { buildTravelerWeapon, katanaSocketLayout } from '../src/actors/weapon-model'
import { Rig, loadActors } from '../src/actors/rig'
import { FirstPersonRig } from '../src/render/first-person'

function makeRig(bladeTip = 1.7) {
  const { scene } = buildTraveler()
  const { katana, saya } = buildTravelerWeapon(bladeTip)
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

test('four static GPU packets preserve the presented body, drapery and weapon poses', t => {
  const { scene, nodes } = makeRig()
  const batch = new TravelerBatch(scene, scene)
  const meshes = batch.display.children as SkinnedMesh[]
  const triangles = meshes.reduce((total, mesh) => total + mesh.geometry.index!.count / 3, 0)
  assert.equal(meshes.length, 4)
  assert.ok(meshes.every(mesh => mesh.isSkinnedMesh && mesh.layers.isEnabled(0)))
  assert.ok(triangles <= 18000)
  const cape = nodes.CapeOuter as SkinnedMesh, scarf = nodes.ScarfSilk as SkinnedMesh
  const drapery = meshes.find(mesh => mesh.name === 'TravelerDrapery')!
  const blade = nodes.ChippedSteel as Mesh
  const steel = meshes.find(mesh => mesh.material === blade.material)!
  const fittings = meshes.find(mesh => mesh.material === (nodes.SayaShell as Mesh).material)!
  const geometryVersions = meshes.map(mesh => (mesh.geometry.attributes.position as BufferAttribute).version)
  const original = new Vector3(), presented = new Vector3()
  function compareSurface(source: Mesh, packet: SkinnedMesh, offset: number) {
    const count = source.geometry.getAttribute('position').count
    for (let i = 0; i < count; i++) {
      source.getVertexPosition(i, original).applyMatrix4(source.matrixWorld)
      packet.getVertexPosition(offset + i, presented).applyMatrix4(packet.matrixWorld)
      assert.ok(original.distanceTo(presented) < 1e-5, source.name + ' GPU bind mismatch')
    }
    return offset + count
  }
  const cloth = new TravelerFabric(nodes)
  scene.position.set(3, 2, -8)
  scene.rotation.y = -.7
  scene.scale.setScalar(1.04)
  nodes.Chest.rotation.y = .51
  nodes.ForeR.rotation.x = -.74
  nodes.Sheath.rotation.z = -.34
  nodes.Weapon.rotation.y = 1.13
  cloth.update(1 / 60, 8, .7, -1, .3, -.5, .2, 3, -8)
  cloth.present()
  batch.sync()
  scene.updateMatrixWorld(true)
  compareSurface(scarf, drapery, compareSurface(cape, drapery, 0))
  compareSurface(blade, steel, 0)
  let offset = 0
  for (const source of Object.values(nodes)) {
    if (source instanceof Mesh && source.material === fittings.material)
      offset = compareSurface(source, fittings, offset)
  }
  assert.equal(offset, fittings.geometry.attributes.position.count)
  assert.deepEqual(meshes.map(mesh => (mesh.geometry.attributes.position as BufferAttribute).version), geometryVersions)
  blade.visible = false
  batch.sync()
  assert.equal(steel.visible, false)
  assert.equal(fittings.visible, true)
  t.diagnostic(meshes.length + ' draws, ' + triangles + ' triangles')
  batch.dispose()
  cloth.dispose()
})

test('first-person draws only the sleeves and armed weapon with posed daylight', async () => {
  await loadActors()
  const hero = new Rig('traveler')
  const view = new FirstPersonRig(hero)
  const body = hero.nodes.TravelerBody as SkinnedMesh
  const skinMaterial = Array.isArray(body.material) ? body.material[0] : body.material
  assert.match(skinMaterial.customProgramCacheKey(), /meadow-cinema-actor/)
  const shader = { ...ShaderLib.physical, uniforms: { ...ShaderLib.physical.uniforms } }
  skinMaterial.onBeforeCompile(shader as never, {} as never)
  const offset = shader.vertexShader.indexOf('#include <skinning_vertex>')
  assert.ok(offset >= 0 && offset < shader.vertexShader.indexOf('vec4 fieldVertex = vec4(transformed'))
  const normal = shader.vertexShader.indexOf('#include <skinnormal_vertex>')
  assert.ok(normal >= 0 && normal < shader.vertexShader.indexOf('#include <normal_vertex>'))
  hero.root.visible = false
  view.update(true)
  const packets = view.root.getObjectByName('TravelerDrawPackets')!.children as SkinnedMesh[]
  const visible = () => packets.filter(mesh => mesh.visible).map(mesh => mesh.name)
  assert.deepEqual(visible(), ['TravelerViewSleeves'])
  hero.carry.draw('manual')
  hero.carry.advance(1)
  view.update(true)
  assert.equal(visible().length, 3)
  const sleeves = packets.find(mesh => mesh.name === 'TravelerViewSleeves')!
  assert.ok(sleeves.geometry.index!.count > 0)
  assert.ok(sleeves.geometry.index!.count < body.geometry.index!.count)
  for (let i = 0; i < sleeves.geometry.index!.count; i++) {
    const vertex = sleeves.geometry.index!.getX(i)
    assert.ok(sleeves.geometry.attributes.sleeve.getX(vertex) > .52)
  }
  view.update(false)
  assert.equal(view.root.visible, false)
  hero.dispose()
})

test('the skinned strips clear the posed body, real saya geometry and each other', t => {
  const { scene, nodes:n } = makeRig()
  const cloth = new TravelerFabric(n)
  const cape = n.CapeOuter as SkinnedMesh, scarf = n.ScarfSilk as SkinnedMesh
  const body = n.TravelerBody as SkinnedMesh
  const saya = ['SayaShell','SayaFittings'].map(name => n[name] as Mesh)
  const local = new Matrix4(), sidePlane = new Matrix4(), hem = new Vector3(), origin = new Vector3()
  const mantleSeam = new Vector3(), scarfSeam = new Vector3()
  const sewn = cape.userData.bodySeam as number[]
  let maxSeamDistance = 0, maxYokeDepth = 0, freeCapeGap = Infinity, freeSilkGap = Infinity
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
    n.Sheath.position.set(.264*pull,.085*pull,-.675*pull)
    n.Sheath.quaternion.setFromUnitVectors(new Vector3(0,1,0),new Vector3(-.13-.224*pull,.48-.272*pull,.87+.042*pull).normalize())
    cloth.update(1/60,speed*9.4,strike,0,0,strike,n.Root.rotation.y,0,0,fall)
    cloth.present()
    scene.updateMatrixWorld(true)
    const hemSample = cape.geometry.attributes.position.count - Math.ceil(cape.userData.gridWidth / 2) - 1
    cape.getVertexPosition(hemSample,hem)
    if (i === 0) origin.copy(hem)
    displacement = Math.max(displacement,hem.distanceTo(origin))
    const intoCape = local.copy(n.Cape.matrixWorld).invert()
    cape.getVertexPosition(cape.userData.gridWidth + Math.floor(cape.userData.gridWidth/2),mantleSeam)
      .applyMatrix4(cape.matrixWorld).applyMatrix4(intoCape)
    cape.getVertexPosition(Math.floor(cape.userData.gridWidth/2),scarfSeam)
      .applyMatrix4(cape.matrixWorld).applyMatrix4(intoCape)
    const depth=mantleSeam.distanceTo(scarfSeam)
    maxYokeDepth = Math.max(maxYokeDepth,depth)
    const knot = scarf.userData.bodySeam as number[]
    body.getVertexPosition(knot[Math.floor(knot.length/2)],mantleSeam).applyMatrix4(body.matrixWorld)
    scarf.getVertexPosition(Math.floor(scarf.userData.gridWidth/2),scarfSeam).applyMatrix4(scarf.matrixWorld)
    assert.ok(scarfSeam.distanceTo(mantleSeam)<1e-6,'the ribbon is sewn to the moving red neck wrap')
    if (i % 6 !== 0) continue
    const outer = faces(cape,local), ribbon = faces(scarf,local)
    const skin = faces(body,local)
    const actor = behind(outer.concat(ribbon),skin,true)
    for (let j = 0; j < cape.userData.gridWidth; j++) {
      cape.getVertexPosition(j,mantleSeam).applyMatrix4(cape.matrixWorld).applyMatrix4(intoCape)
      body.getVertexPosition(sewn[j],scarfSeam).applyMatrix4(body.matrixWorld).applyMatrix4(intoCape)
      assert.ok(mantleSeam.distanceTo(scarfSeam)<1e-6,'the complete shoulder seam must stay welded in pose')
      maxSeamDistance = Math.max(maxSeamDistance,seamDistance(mantleSeam,skin))
    }
    const looseCape = freeTriangles(cape,outer)
    const looseSilk = freeTriangles(scarf,ribbon)
    freeCapeGap = Math.min(freeCapeGap,behind(looseCape.concat(looseSilk),skin,true).gap)
    freeSilkGap = Math.min(freeSilkGap,behind(looseSilk,outer).gap)
    // Sheath separation is lateral, so measure it along X, including cases
    // where projecting onto XY would yield zero overlapping triangle pairs.
    sidePlane.makeRotationY(-Math.PI/2).multiply(local)
    const lateral = faces(cape,sidePlane).concat(faces(scarf,sidePlane))
    const weapon = behind(lateral,saya.flatMap(mesh => faces(mesh,sidePlane)))
    const layers = behind(ribbon,outer)
    capeGap = Math.min(capeGap,actor.gap)
    sayaGap = Math.min(sayaGap,weapon.gap)
    scarfGap = Math.min(scarfGap,layers.gap)
    overlaps += actor.overlaps + weapon.overlaps + layers.overlaps
  }
  cloth.dispose()
  assert.ok(overlaps > 1000)
  assert.ok(capeGap >= -.00001 && scarfGap >= -.00001 && maxSeamDistance < .00001 &&
    sayaGap > .010 && freeCapeGap > .010 && freeSilkGap > .010,
    JSON.stringify({ body:capeGap, saya:sayaGap, scarf:scarfGap, maxSeamDistance, freeCapeGap, freeSilkGap }))
  assert.ok(maxYokeDepth < .085, 'the first 6 cm shoulder gusset must stay attached at speed: '+maxYokeDepth)
  assert.ok(Number.isFinite(sayaGap))
  assert.ok(displacement > .10)
  t.diagnostic(JSON.stringify({ checkedOverlaps:overlaps, body:capeGap, saya:sayaGap, scarf:scarfGap, displacement, maxSeamDistance, maxYokeDepth, freeCapeGap, freeSilkGap }))
})

function seamDistance(stitch: Vector3, surface: ReturnType<typeof faces>) {
  const face = new Triangle(), closest = new Vector3()
  let minimum = Infinity
  for (const {points:[a,b,c]} of surface) {
    face.set(a,b,c).closestPointToPoint(stitch,closest)
    minimum = Math.min(minimum,stitch.distanceToSquared(closest))
  }
  return Math.sqrt(minimum)
}

test('a diagonal back carry clears the full scabbard during a running stride and cross-body cut', t => {
  const { scene, nodes:n } = makeRig(katanaSocketLayout.bladeTip[2])
  const back = new Object3D()
  back.position.set(-.21,1.23,-.32)
  back.rotation.set(.04,.07,-.69)
  back.add(...n.Sheath.children.filter(node => node.name !== 'Mouth'))
  scene.add(back)
  const fabric = new TravelerFabric(n,back)
  const cape = n.CapeOuter as SkinnedMesh, pin = new Vector3()
  const frame = new Matrix4(), cross = new Matrix4()
  let distance = 0, clearance = Infinity, maxYokeDepth = 0, signedBody = Infinity, signedSilk = Infinity
  for (let i = 0; i < 72; i++) {
    // Keep the planted shoulder outside its own ribcage on the backswing.
    // The cut then adds the map explorer's forward strike and folded elbow
    // to the full 1.2-radian test stride.
    const stride=Math.sin(i*.14), swing=Math.max(0,Math.sin(i*.083))**3
    n.ArmR.rotation.set(-1.2*stride-1.82*swing,0,-.09-.5*Math.abs(stride)-1.03*swing)
    n.ArmL.rotation.set(.47*stride-.49*swing,0,.09-.32*swing)
    n.ForeR.rotation.x=-.52-.37*swing
    n.ForeL.rotation.x=-.52-.13*swing
    n.ThighR.rotation.x = Math.sin(i*.14)*.68
    n.ThighL.rotation.x = -n.ThighR.rotation.x
    fabric.update(1/60,7,.75,-.5,.2,.65,i*.035,0,0)
    fabric.present()
    if (i%3) continue
    scene.updateMatrixWorld(true)
    frame.copy(n.Cape.matrixWorld).invert()
    cape.getVertexPosition(Math.floor(cape.userData.gridWidth/2),pin).applyMatrix4(cape.matrixWorld).applyMatrix4(frame)
    const skin = faces(n.TravelerBody as SkinnedMesh,frame), outer = faces(cape,frame)
    const ribbon = faces(n.ScarfSilk as SkinnedMesh,frame)
    distance = Math.max(distance,seamDistance(pin,skin))
    signedBody = Math.min(signedBody,behind(outer.concat(ribbon),skin,true).gap)
    signedSilk = Math.min(signedSilk,behind(ribbon,outer).gap)
    const free = cape.getVertexPosition(cape.userData.gridWidth+Math.floor(cape.userData.gridWidth/2),new Vector3())
      .applyMatrix4(cape.matrixWorld).applyMatrix4(frame)
    maxYokeDepth = Math.max(maxYokeDepth,pin.distanceTo(free))
    cross.makeRotationY(Math.PI/2).multiply(frame)
    const cloth = faces(cape,cross).concat(faces(n.ScarfSilk as SkinnedMesh,cross))
    const saya = ['SayaShell','SayaFittings','SayaLiner'].flatMap(name=>faces(n[name] as Mesh,cross))
    clearance = Math.min(clearance,behind(cloth,saya,true).gap)
  }
  fabric.dispose()
  assert.ok(clearance > .014 && Number.isFinite(clearance) && distance < .00001,
    JSON.stringify({clearance,distance,signedBody,signedSilk,maxYokeDepth}))
  assert.ok(maxYokeDepth < .17, 'keep the upper yoke compact over the diagonal back carry: '+maxYokeDepth)
  assert.ok(signedBody >= -.00001 && signedSilk >= -.00001, JSON.stringify({signedBody,signedSilk}))
  t.diagnostic(JSON.stringify({backCarrySheath:clearance,maxSeamDistance:distance,maxYokeDepth,signedBody,signedSilk}))
})

test('cloth accepts custom scabbard meshes and excludes stowed weapons at the mouth', () => {
  const mount=new Object3D(), mouth=new Object3D(), caseMesh=new Mesh(new BoxGeometry(.05,.6,.09).toNonIndexed())
  caseMesh.name='Parade weapon sleeve'
  mouth.name='Mouth'
  const blade=new Mesh(new BoxGeometry(.06,2,.12))
  mount.add(caseMesh,mouth); mouth.add(blade)
  mount.updateMatrixWorld(true)
  const boxes=sheathSupports(mount)
  assert.ok(boxes.length>0)
  assert.ok(boxes.every(box=>box.min.y>-.31 && box.max.y<.31))
  caseMesh.geometry.dispose(); blade.geometry.dispose()
})

test('every cape panel joins the shoulder seam and hem while the five gores move independently', () => {
  const {nodes:n}=makeRig(), fabric=new TravelerFabric(n)
  const cape=n.CapeOuter as SkinnedMesh, scarf=n.ScarfSilk as SkinnedMesh
  assert.equal(scarf.skeleton.bones.filter(b=>b.name.startsWith('RibbonRib')).length,9)
  const uv=cape.geometry.attributes.uv
  assert.equal(uv.getX(Math.floor(cape.userData.gridWidth/2)),.5)
  assert.equal(uv.getY(uv.count-1),1)
  const width=cape.userData.gridWidth, index=cape.geometry.index!
  const lastRow=uv.count-width, positions=cape.geometry.attributes.position
  const faces = new Set<string>()
  for (let t=0;t<index.count;t+=3) {
    faces.add([index.getX(t),index.getX(t+1),index.getX(t+2)].sort((a,b)=>a-b).join(','))
  }
  for (let row=0;row<lastRow;row+=width) for (let column=0;column<width-1;column++) {
    const a=row+column, b=a+1, c=a+width, d=c+1
    assert.ok(faces.has([a,b,c].join(',')) && faces.has([b,c,d].join(',')),
      `the cape has a missing triangle at row ${row/width}, column ${column}`)
  }
  const middle=lastRow+Math.floor(width/2)
  for (let j=lastRow+1;j<positions.count;j++) {
    assert.ok(Math.abs(positions.getY(j)-positions.getY(j-1))<.018,'the curved hem has no cuts or steps')
  }
  assert.ok(positions.getY(middle)<positions.getY(lastRow),'the unbroken back falls below the sides')
  assert.ok(positions.getX(lastRow+width-3)-positions.getX(lastRow+2)>.60,'the side drape must span both hips')
  const moving=['LeftFront','LeftBack','CenterBack','RightBack','RightFront'].map(name=>n[name+'Rib5'])
  assert.ok(moving.every(b=>b instanceof Bone))
  n.ThighL.rotation.x=-.91
  for(let i=0;i<80;i++) fabric.update(1/120,5,.4,0,0,.5,0,0,0)
  fabric.present()
  assert.ok(moving[0].quaternion.angleTo(moving[4].quaternion)>.015)
  assert.ok(moving[2].quaternion.angleTo(moving[4].quaternion)>.05)
  fabric.dispose()
})

test('angular cloth chains lag a wind step, settle after a stop and agree across frame rates', t => {
  function sequence(hz: number) {
    const { scene, nodes:n } = makeRig()
    const cape = n.CapeOuter as SkinnedMesh, cloth = new TravelerFabric(n)
    // Normal hip carry at rest, independent of the root turn.
    n.Sheath.quaternion.setFromUnitVectors(new Vector3(0,1,0),new Vector3(-.13,.48,.87).normalize())
    const tip = new Vector3(), rest = new Vector3(), prior = new Vector3(), dir = new Matrix4()
    const samples: Vector3[] = []
    let maxSteadyStep = 0, yaw = 0, z = 0
    for (let tick = 0; tick <= hz*4; tick++) {
      const time = tick/hz
      const moving = time >= .5 && time < 2
      const speed = moving ? 8.2 : 0
      if (moving) { yaw += 1.35/hz; z += speed/hz }
      n.Root.rotation.y = yaw
      cloth.update(1/hz,speed,0,0,0,0,yaw,0,z,0,0,0)
      cloth.present()
      scene.updateMatrixWorld(true)
      dir.copy(n.Cape.matrixWorld).invert().multiply(cape.matrixWorld)
      const hemSample = cape.geometry.attributes.position.count - Math.ceil(cape.userData.gridWidth / 2) - 1
      cape.getVertexPosition(hemSample,tip).applyMatrix4(dir)
      if (tick === Math.round(.4*hz)) rest.copy(tip)
      if (time > 1.5 && time < 1.9) maxSteadyStep = Math.max(maxSteadyStep,tip.distanceTo(prior))
      if (tick%(hz/2) === 0) samples.push(tip.clone())
      prior.copy(tip)
    }
    cloth.dispose()
    return { samples, rest, maxSteadyStep }
  }
  const low = sequence(30), high = sequence(120)
  const separation = Math.max(...low.samples.map((p,i) => p.distanceTo(high.samples[i])))
  const launched = high.samples[3].distanceTo(high.rest)
  const stopping = high.samples[4].distanceTo(high.rest)
  const returned = high.samples.at(-1)!.distanceTo(high.rest)
  t.diagnostic(JSON.stringify({ max30vs120:separation, launched, stopping, returned, maxSteadyStep120:high.maxSteadyStep }))
  assert.ok(separation < .055 && high.maxSteadyStep < .008)
  assert.ok(launched > .30 && stopping > .25 && returned < .035)
})
