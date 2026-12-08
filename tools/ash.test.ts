import assert from 'node:assert/strict'
import test, { before } from 'node:test'
import RAPIER from '@dimforge/rapier3d-compat'
import { Group, MeshStandardMaterial, PerspectiveCamera, Vector3 } from 'three'
import { initPhysics, Physics } from '../src/core/physics'
import { createMap } from '../src/maps/ash'
import { ordinaryMotion } from '../src/maps/types'
import { townMemories } from '../src/maps/ash/memories'
import { epicenter, receiverDepths } from '../src/maps/ash/shadows'
import { ASH_WALLS, buildRuins } from '../src/maps/ash/ruins'
import { ashHeight, buildTerrain } from '../src/maps/ash/terrain'

before(initPhysics)

function site() {
  const world = new RAPIER.World({ x:0, y:-21, z:0 })
  const root = new Group(), stone = new MeshStandardMaterial()
  const materials = { stone, limestone:stone, shadow:stone, iron:stone }
  const terrain = buildTerrain(root, world, materials)
  const ruins = buildRuins(root, world, materials, ashHeight)
  world.step()
  const ray = (origin: Vector3, dir: Vector3, length: number) =>
    world.castRay(new RAPIER.Ray(origin, dir), length, false, RAPIER.QueryFilterFlags.ONLY_FIXED)
  return { world, root, ruins, ray, dispose() {
    ruins.dispose()
    terrain.dispose()
    assert.equal(root.children.length, 0)
    stone.dispose()
    world.free()
  } }
}

test('a grounded traveler can cross all four stair flights and reach the empty 45-metre court', () => {
  const map = site()
  try {
    const from = new Vector3(2, ashHeight(2, -5), -5)
    const actor = new Physics({ world:map.world, spawn:from.toArray(), height:ashHeight, size:280 })
    for (let i = 0; i < 120 * 24 && actor.pos.z > -102; i++)
      actor.tick(1/120, 0, -1, false, 6.4, 0, 10)
    assert(actor.pos.z <= -102, 'Traveler stopped at ' + actor.pos.toArray())
    assert(Math.abs(actor.pos.y - 24) < .12 && actor.grounded)
    const down = new Vector3(0,-1,0)
    for (let row=0; row<12; row++) for (let column=0; column<8; column++) {
      const x = -9 + column * 3, z = -7.25 - row * 3.78
      const hit = map.ray(new Vector3(x,80,z), down, 100)
      assert(hit && Math.abs(80 - hit.timeOfImpact - ashHeight(x,z)) < .006, 'Riser at ' + [x,z])
    }
    for (let i=0; i<15; i++) {
      const a = i * 2 * Math.PI / 15, r = i === 0 ? 0 : 21.9
      const x = 12 + r*Math.cos(a), z = -108 + r*Math.sin(a)
      const hit = map.ray(new Vector3(x,70,z), down, 80)
      assert(hit && Math.abs(70-hit.timeOfImpact-24)<.006, 'Court obstructed at ' + [x,z])
    }
  } finally { map.dispose() }
})

test('the vanished bridge has solid tall piers, clear spans and open doorways through the old town', async () => {
  const map = site()
  try {
    const down = new Vector3(0,-1,0)
    for (let i=-3; i<=3; i++) {
      const x = i*16, z = 47 + x*.31
      // Bearing seats may be cleft through the centre. Sample both shoulders and both saddles.
      const crowns = [-2.2,0,2.2].flatMap(dx => [-2,0,2].map(dz => {
        const hit = map.ray(new Vector3(x+dx,50,z+dz), down, 90)
        return hit ? 50-hit.timeOfImpact-ashHeight(x,z) : 0
      }))
      assert(Math.max(...crowns) >= 14, 'Missing pier crown ' + i + ': ' + crowns)
      if (i === 3) break
      const gapX = x+8, gapZ = 47 + gapX*.31
      const gap = map.ray(new Vector3(gapX,50,gapZ), down, 90)
      assert(gap && Math.abs(50 - gap.timeOfImpact - ashHeight(gapX,gapZ)) < .01)
    }
    for (const [x,z,w,,yaw] of ASH_WALLS) {
      const normal = new Vector3(Math.sin(yaw),0,Math.cos(yaw))
      const side = new Vector3(Math.cos(yaw),0,-Math.sin(yaw))
      const eye = new Vector3(x, ashHeight(x,z)+2.1, z).addScaledVector(normal,3)
      const toward = normal.clone().negate()
      assert.equal(map.ray(eye.clone().addScaledVector(side,w*.235),toward,6), null, 'Door blocked ' + [x,z])
      assert(map.ray(eye.clone().addScaledVector(side,-w*.22),toward,6), 'Masonry gap ' + [x,z])
    }
    // A visual arriving after unload must release its owned buffers, without resurrecting the mount.
    let loaded!: (asset: {object:Group;release():void}) => void, released = 0
    const result = map.ruins.replaceHero('central-cutwater', () => new Promise(resolve => { loaded = resolve }))
    map.ruins.dispose()
    loaded({ object: new Group(), release() { released++ } })
    assert.equal(await result, false)
    assert.equal(released, 1)
  } finally { map.dispose() }
})

test('the wind falls quiet once on entering the procession and recovers while standing still', () => {
  const map = createMap(), camera = new PerspectiveCamera(), still = new Vector3()
  const near = new Vector3(3.7, ashHeight(3.7,-12.6), -12.6)
  const far = new Vector3(...map.getSpawn().at)
  let t = 0
  const wait = (position:Vector3, seconds:number, mode:'walk'|'fly'='walk') => {
    for(let i=0; i<seconds*60; i++) {
      t += 1/60
      map.update(1/60, t, position, still, camera, { grounded:true, motion:ordinaryMotion, mode })
    }
  }
  wait(near,1,'fly')
  assert.equal(map.activity!().disturbed,0)
  wait(near,1)
  assert(map.windHush!() > .8)
  wait(near,6)
  assert(map.windHush!() < .2)
  assert.equal(map.activity!().disturbed,1)
  wait(far,3)
  wait(near,1)
  assert.equal(map.activity!().disturbed,2)
  map.dispose()
})

test('the falling silhouette bakes the source-facing cutwater, ahead of the rear masonry and riverbed', () => {
  const map = site()
  const stamp = townMemories().find(s => s.pose === 'falling')!
  const depth = receiverDepths([stamp])
  try {
    depth.bake(map.world)
    const { data, width, height } = depth.texture.image
    const mid = height/2
    const samples = [mid-1,mid].flatMap(y => [mid-1,mid].map(x => Number(data[y*width+x])))
    const torso = new Vector3(stamp.x, stamp.y+stamp.height/2, stamp.z)
    const ray = torso.clone().sub(epicenter).normalize()
    const front = map.ray(torso,ray,100)
    assert(front && front.timeOfImpact > 0 && front.timeOfImpact < 3)
    assert(samples.every(s => s > 0 && Math.abs(s - front.timeOfImpact) < .2),
      'Depth texels must describe the first physical receiving face: ' + samples)
    const offset = front.timeOfImpact + 1.4
    const behind = map.ray(torso.clone().addScaledVector(ray,offset),ray,100)
    assert(behind && behind.timeOfImpact+offset > Math.max(...samples)+1.2,
      'A rear receiver must lie behind the entire silhouette depth footprint')
  } finally { depth.texture.dispose(); map.dispose() }
})
