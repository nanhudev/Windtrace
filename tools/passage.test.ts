import test from 'node:test'
import assert from 'node:assert/strict'
import { arms, atFire, balance, chapters, finishStage, loadPassage, maxHealth, newPassage, savePassage } from '../src/flow/passage'
import { encounters } from '../src/game/crossing'
import { unlockedArms } from '../src/flow/passage'
import { getWeaponModule } from '../src/weapons/registry'
import { stride, roadHeight, roadX, blendAt, campAt } from '../src/world/road-profile'

const victory={kills:7,parries:2,elapsed:32.6}
test('one trophy per boss and only the last trophy carried over',()=>{
  let p=newPassage(19)
  for (const opening of ['katana','chain','katana']) {
    assert.deepEqual(unlockedArms(p),[opening])
    for(let i=0;i<5;i++){
      const before=unlockedArms(p)
      p=finishStage(p,victory)
      assert.equal(new Set(unlockedArms(p)).size,i+2)
      assert.deepEqual(unlockedArms(p).slice(0,-1),before)
      for (const id of Object.keys(arms) as (keyof typeof arms)[])
        if (!unlockedArms(p).includes(id)) assert.equal(atFire(p,id),p)
      if(i<4) p=atFire(p,'advance')
    }
    const last=unlockedArms(p).at(-1)
    p=newPassage(22,p)
    assert.equal(p.arms,last)
  }
})
test('five chapters on one route, four camps, no repeated payouts',()=>{
  let p=newPassage(57)
  assert.equal(atFire(p,'level'),p)
  for (let i=0;i<chapters.length;i++) {
    assert.equal(p.stage,i)
    assert.equal(p.phase,'fight')
    assert.equal(maxHealth(p),100+6*i)
    assert.equal(balance(p),0)
    const groups=encounters(p)
    assert.equal(groups.length,4)
    assert.deepEqual(groups,encounters(p))
    assert.deepEqual(groups.map(g=>g.boss),[false,false,false,true])
    assert.ok(groups.every((g,n)=>g.z< (n?groups[n-1].z:-stride*i) && g.z>campAt(i).z))
    p=finishStage(p,victory)
    assert.equal(finishStage(p,victory),p)
    if(i===4)break
    const art=(['mirror','step','moon','tide'] as const)[i]
    assert.equal(balance(p),3)
    p=atFire(atFire(p,'level'),art)
    assert.equal(atFire(p,art),p)
    assert.equal(atFire(p,'level'),p)
    assert.equal(atFire(p,'chain'),p)
    const prize=(['reed','rime','petal','dusk'] as const)[i]
    p=atFire(p,prize)
    assert.equal(p.arms,prize)
    p=atFire(p,'advance')
  }
  assert.equal(p.phase,'clear')
  assert.equal(p.kills,35)
  assert.equal(p.seconds,165)
  assert.equal(atFire(p,'advance'),p)
})

test('a stale camp tab cannot spend again, corrupted saves do not enter combat',()=>{
  let data:string|null=null
  const storage={getItem:()=>data,setItem:(_key:string,next:string)=>{data=next}}
  assert.equal(loadPassage(storage),null)
  const p=newPassage(57),fire=finishStage(p,victory)
  assert.ok(savePassage(p,null,storage))
  assert.ok(savePassage(fire,p,storage))
  assert.deepEqual(loadPassage(storage),fire)
  assert.ok(savePassage(atFire(fire,'reed'),fire,storage))
  assert.equal(savePassage(atFire(fire,'level'),fire,storage),false)
  assert.equal(loadPassage(storage)?.arms,'reed')
  data=JSON.stringify({...fire,arms:'dusk'})
  assert.deepEqual(loadPassage(storage),fire)
  for(const invalid of [{stage:-1},{stage:5},{arts:['mirror','mirror']},{level:4},{arms:'oops'},{phase:'clear'}]){
    data=JSON.stringify({...fire,...invalid})
    assert.equal(loadPassage(storage),null)
  }
})

test('the biome midpoint and the continuous walkable surface meet at every camp',()=>{
  for(let i=0;i<5;i++){
    assert.equal(blendAt(-(i+.5)*stride),i)
    if (i===4)break
    const {x,z}=campAt(i)
    assert.ok(Math.abs(blendAt(z)-i-.5)<1e-6)
    assert.equal(roadHeight(x,z),roadHeight(x-1.6,z+3))
    assert.ok(Math.abs(roadHeight(x,z+.01)-roadHeight(x,z-.01))<.02)
  }
  for(let j=0;j<stride*5;j++){
    assert.ok(Math.abs(roadHeight(roadX(-j),-j)-roadHeight(roadX(-j-1),-j-1))<.91)
    assert.ok(blendAt(-j)<=blendAt(-j-1))
  }
})

test('all six kits expose usable, distinct attack tracks and grips',()=>{
  const timing=new Set<number>()
  for(const id of Object.keys(arms)){
    const kit=getWeaponModule(id)
    assert.equal(kit.id,id)
    const {sockets}=kit.buildVisuals()
    assert.ok(sockets.bladeTip.distanceTo(sockets.bladeBase)>.22)
    for(const stage of kit.stageActions) {
      const clip=kit.combatActions[stage]
      assert.ok(clip.windows.activeHit && clip.damage && clip.damage>0)
      if(kit.gripMode==='one_hand')assert.ok(clip.keyframes.every(k=>k.twoHandGripWeight===0))
    }
    timing.add(kit.combatActions.cut1.duration)
  }
  assert.equal(timing.size,6)
})
