import assert from 'node:assert/strict'
import test from 'node:test'
import { Bone, SkinnedMesh, Vector3 } from 'three'
import { Rig, loadActors } from '../src/actors/rig'
import { masterColors } from '../src/actors/traveler-material'
import { buildTraveler, travelerBladeTip, travelerPanels } from '../src/actors/traveler-procedural'

test('Traveler sockets keep their animation, portrait and weapon contracts', () => {
  const { scene, animations, eyes, eyeGlow } = buildTraveler()
  const parents: Record<string, string> = {
    Root: 'Scene', Pelvis: 'Root', Spine: 'Pelvis', Chest: 'Spine', Head: 'Chest',
    Weapon: 'HandR', Sheath: 'Pelvis', Mouth: 'Sheath', BladeBase: 'Weapon',
    BladeTip: 'Weapon', TsukaRear: 'Weapon', Cape: 'Chest', Scarf: 'MantleRib0',
  }
  for (const side of ['L','R']) {
    for (const [child,parent] of [
      ['Clav','Chest'], ['Arm','Clav'], ['Fore','Arm'], ['Hand','Fore'],
      ['Thigh','Pelvis'], ['Shin','Thigh'], ['Foot','Shin'],
    ]) parents[child + side] = parent === 'Chest' || parent === 'Pelvis' ? parent : parent + side
  }
  for (const [name, parent] of Object.entries(parents)) {
    const node = scene.getObjectByName(name)
    assert.ok(node instanceof Bone, name)
    assert.equal(node.parent?.name, parent, name)
  }
  assert.deepEqual(scene.getObjectByName('BladeTip')!.position.toArray(), [...travelerBladeTip])
  assert.deepEqual(animations.map(clip => clip.name), ['Idle', 'Run', 'BattleStep'])
  assert.equal(eyes.parent, scene.getObjectByName('Head'))
  assert.equal(eyes.getObjectByProperty('isMesh', true), undefined)
  eyeGlow.value = .8
  assert.equal(buildTraveler().eyeGlow.value, 0)
  for (const [name, dimensions] of [['CapeOuter', travelerPanels.cape], ['ScarfSilk', travelerPanels.scarf]] as const) {
    const mesh = scene.getObjectByName(name)
    assert.ok(mesh instanceof SkinnedMesh)
    const [columns, rows] = dimensions
    assert.equal(mesh.geometry.attributes.position.count, (columns + 1) * (rows + 1))
  }
})

test('the deep hood keeps the traveler close to eight heads tall in a neutral stance', () => {
  const { scene } = buildTraveler()
  const body = scene.getObjectByName('TravelerBody') as SkinnedMesh
  scene.updateMatrixWorld(true)
  const { position, color } = body.geometry.attributes
  const rim = masterColors('binding', .16)
  const vertex = new Vector3()
  let sole = Infinity, crown = -Infinity, chin = Infinity
  for (let i = 0; i < position.count; i++) {
    body.getVertexPosition(i,vertex)
    sole = Math.min(sole,vertex.y)
    crown = Math.max(crown,vertex.y)
    // The first folded edge inside the hood is the visible jawline.
    if (rim.every((channel,j) => Math.abs(color.getComponent(i,j)-channel) < 1e-6))
      chin = Math.min(chin,vertex.y)
  }
  const units = (crown-sole)/(crown-chin)
  assert.ok(units >= 7.7 && units <= 8.3, 'neutral height in hood units: '+units)
})

test('the sewn armholes and fork distribute stretch during the three cut silhouettes', async () => {
  await loadActors()
  const actor = new Rig('traveler')
  try {
    const body = actor.nodes.TravelerBody as SkinnedMesh
    const { position } = body.geometry.attributes, indices = body.geometry.index!
    const rest = Array.from({length:position.count},(_,i) => new Vector3().fromBufferAttribute(position,i))
    const posed = rest.map(() => new Vector3())
    const edges = new Map<number,{a:number; b:number; length:number}>()
    for (let i = 0; i < indices.count; i += 3) for (let j = 0; j < 3; j++) {
      const a = indices.getX(i+j), b = indices.getX(i+(j+1)%3)
      const key = Math.min(a,b)*position.count+Math.max(a,b)
      if (!edges.has(key)) edges.set(key,{a,b,length:rest[a].distanceTo(rest[b])})
    }
    const origin = new Vector3(0,.1,0)
    actor.scabbard!.setGround(()=>0)
    actor.carry.draw('manual')
    actor.carry.advance(1)
    for (let stage = 0; stage < 3; stage++) {
      for (let frame = 0; frame <= 32; frame++)
        actor.update(1/120,origin,0,0,true,0,'cut',frame/90,stage)
      actor.root.updateMatrixWorld(true)
      for (let i = 0; i < posed.length; i++) body.getVertexPosition(i,posed[i])
      let max = 0
      for (const {a,b,length} of edges.values())
        max = Math.max(max,posed[a].distanceTo(posed[b])/length)
      assert.ok(max < 2.2,'stage '+stage+' stretches an edge by '+max)
    }
  } finally {
    actor.dispose()
  }
})
