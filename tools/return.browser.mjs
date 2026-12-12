import { launch,url } from './browser.mjs'
import { mkdir,writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const out='.runtime/return'
await mkdir(out,{recursive:true})
const {page,browser}=await launch({width:1200,height:720})
const errors=[], cases=[]
page.on('pageerror',e=>errors.push(e.message))
page.on('console',m=>{if(m.type()==='error'||/Shader Error|INVALID_OPERATION/.test(m.text()))errors.push(m.text())})
try{
  await page.goto(url+'/?qa=traveler')
  await page.waitForFunction(()=>window.travelerReview?.chase,undefined,{timeout:90000})
  await page.evaluate(async()=>{
    const {g,step,render,chase}=window.travelerReview
    const {attacks}=await import('/src/game/enemy-attacks.ts')
    window.setup=(kind,stage=0)=>{
      g.start(571,false)
      for(const e of g.enemies)e.rig.dispose()
      g.enemies.splice(0)
      g.physics.reset(0,5)
      g.input.yaw=0
      chase.reset()
      const enemy=g.spawn(kind,0,kind==='beast'?2.4:3.33,-1,0,stage?{stage,boss:stage===4?'无名归客':'千鸟宫守'}:undefined)
      enemy.face=0
      enemy.rig.carry.advance(1)
      enemy.wind(attacks[kind][kind==='duelist'?1:0])
      return enemy
    }
    window.check=(kind,guard)=>{
      const e=window.setup(kind)
      let press=Infinity
      const before=e.hp
      for(let i=0;i<490;i++){
        if(guard && g.elapsed>=press){
          document.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyQ'}))
          document.dispatchEvent(new KeyboardEvent('keyup',{code:'KeyQ'}))
          press=Infinity
        }
        step(1)
        if(e.flash && !e.beat.danger) press=g.elapsed+.145
        if(g.parries>0 || g.hp<100)break
      }
      render('play')
      return {kind,guard,before,parries:g.parries}
    }
    window.snap=n=>{
      step(n)
      render('play')
      return {age:g.returnAge,yaw:chase.camera.rotation.y,input:g.input.yaw,
        stage:g.sword.stage,counters:g.counters,hp:g.enemies[0].hp,
        contacts:g.events.filter(event=>event.name==='riposte-hit').length}
    }
  })
  for(const kind of ['roamer','guardian','beast','duelist','miss']){
    const state=await page.evaluate(k=>window.check(k==='miss'?'roamer':k,k!=='miss'),kind)
    const frames=[]
    for(const n of [0,16,12,7,14,57]){
      const f=await page.evaluate(n=>window.snap(n),n)
      frames.push(f)
      if(kind==='guardian'||kind==='duelist')await page.screenshot({path:out+'/'+kind+frames.length+'.jpg',quality:95})
    }
    cases.push({...state,frames})
    console.log(kind,state.parries,frames.map(f=>[f.age.toFixed(2),f.stage,f.contacts,f.hp,f.yaw.toFixed(2)]))
  }
  await page.evaluate(async()=>{
    const {g,step,render}=travelerReview
    const cam=travelerReview.chase.camera.clone(false)
    cam.fov=38
    cam.updateProjectionMatrix()
    window.portrait=(kind,province)=>{
      const e=window.setup(kind,province)
      step(3)
      const p=e.pos,h=e.spec.h
      cam.position.set(p.x+.68*h,p.y+.78*h,p.z+(kind==='beast'?2.16:1.82)*h)
      cam.lookAt(p.x,p.y+.58*h,p.z)
      cam.updateMatrixWorld()
      g.hero.root.visible=false
      render(cam)
    }
  })
  for(const [kind,province] of [['roamer',0],['guardian',0],['beast',0],['wisp',0],['duelist',0],['duelist',1],['duelist',4]]){
    await page.evaluate(([kind,p])=>window.portrait(kind,p),[kind,province])
    await page.screenshot({path:out+'/'+kind+'-'+province+'.jpg',quality:94})
  }
  for(let province=0;province<5;province++){
    const receipt=await page.evaluate(province=>{
      const {g,step,render,chase}=travelerReview
      g.start(571,false)
      g.hero.root.visible=true
      for(const e of g.enemies)e.rig.dispose()
      g.enemies.splice(0)
      g.physics.reset(0,12)
      g.input.yaw=0
      chase.reset()
      const e=g.spawn(province===2?'guardian':'duelist',0,0,-1,0,{stage:province,
        boss:['残塔剑士','千鸟宫守','覆沙镇将','霜脊剑客','无名归客'][province]})
      e.station(-1,0,g.physics.pos)
      e.face=0
      e.wake()
      window.arrival=n=>{
        step(n)
        render()
        return {phase:e.phase,hp:g.hp,state:e.state,dist:chase.camera.position.distanceTo(e.pos),
          events:g.events.filter(e=>e.name==='boss-arrival').length}
      }
      return window.arrival(3)
    },province)
    const shots=[receipt]
    for(const n of [97,74,28,69]){
      shots.push(await page.evaluate(n=>window.arrival(n),n))
      await page.screenshot({path:out+'/entrance-'+province+'-'+shots.length+'.jpg',quality:96})
    }
    console.log('entrance',province,shots.map(s=>[s.state,s.dist.toFixed(2)]))
    assert.ok(shots[1].dist<5.1 && shots.at(-1).dist>8)
    assert.ok(shots.every(s=>s.hp===100))
    assert.equal(shots.at(-1).events,1)
  }
  assert.deepEqual(errors,[])
  for(const c of cases) {
    const last=c.frames.at(-1)
    assert.equal(last.counters,c.guard?1:0,c.kind)
    assert.equal(last.contacts,c.guard?1:0,c.kind)
    if(c.guard){
      assert.ok(c.frames.some(f=>Math.abs(f.yaw-f.input)>.35))
      assert.ok(last.hp<c.before)
    }
    assert.ok(Math.abs(last.yaw-last.input)<.12)
  }
}finally{
  await writeFile(out+'/report.json',JSON.stringify({cases,errors},null,2))
  await browser.close()
}
