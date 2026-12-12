import { launch, url } from './browser.mjs'
import { mkdir,writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const output='.runtime/passage'
await mkdir(output,{recursive:true})
const {browser,page}=await launch({width:1200,height:720})
const errors=[], stages=[],walks=[],camps=[]
page.on('pageerror',e=>errors.push(e.stack))
page.on('console',m=>{if(m.type()==='error'||/Shader Error|INVALID_OPERATION/.test(m.text()))errors.push(m.text())})
page.setDefaultTimeout(40000)
const shot=async(name)=>page.screenshot({path:output+'/'+name+'.jpg',quality:92})
const click=action=>page.locator('[data-action="'+action+'"]').first().click()
const key='windtrace.passage.v1'
try {
  await page.goto(url)
  await page.evaluate(()=>localStorage.setItem('windtrace.preferences.v1',JSON.stringify({quality:1,lookMode:'drag',muted:true})))
  await page.locator('#loading').waitFor({state:'hidden'})
  await shot('title')
  await click('passage')
  await page.waitForURL(href=>href.searchParams.has('journey'))
  await page.locator('#hud').waitFor({state:'visible'})
  await page.goto(url+'/?journey=1&qa=journey')
  await page.waitForFunction(()=>window.crossingReview?.game.mode==='play')
  await page.evaluate(()=>{window.firstWorld=crossingReview.game.physics.world})
  // Steer on the real character controller. Every step is checked for leaps.
  async function walk(toCamp=false) {
    const result=await page.evaluate(async camp=>{
      const {roadX}=await import('/src/world/road-profile.ts')
      const g=crossingReview.game
      const target=camp?g.crossing.camp:g.crossing.current
      const pos=g.physics.pos
      const boss=!camp && target.boss ? g.enemies.find(e=>e.hp>0 && e.spec.rank==='boss') : null
      const end=boss ? boss.home.z+10 : target.z+(camp?0:8)
      let steps=0,discontinuity=0
      g.input.keys.add('KeyW')
      while(pos.z>end && g.mode==='play' && steps++<2600) {
        const x=pos.x,y=pos.y,z=pos.z
        g.input.yaw=Math.atan2(x-roadX(z-2.2),2.2)
        g.tick(1/120)
        discontinuity=Math.max(discontinuity,Math.hypot(pos.x-x,pos.y-y,pos.z-z))
      }
      g.input.keys.clear()
      g.input.yaw=0
      return {steps,discontinuity,position:pos.toArray(),mode:g.mode,same:g.physics.world===window.firstWorld}
    },toCamp)
    console.log('walk',result)
    walks.push(result)
    assert.ok(result.steps<2600 && result.discontinuity<.33 && result.same)
    if(toCamp)assert.equal(result.mode,'won')
  }
  for(let stage=0;stage<5;stage++){
    await page.waitForTimeout(400)
    await shot('entry-'+stage)
    const state=await page.evaluate(()=> {
      const g=crossingReview.game
      return {stage:g.passage.stage,weapon:g.hero.weaponModule.id,name:g.area,hp:g.hp,count:g.enemies.length}
    })
    console.log(state)
    assert.equal(stage,state.stage)
    assert.equal(state.hp,100+6*stage)
    assert.ok(state.count>=2)
    stages.push(state)
    await page.keyboard.press('r')
    await page.waitForTimeout(600)
    await page.keyboard.down('q')
    await page.keyboard.press('v')
    await page.waitForTimeout(260)
    await shot('first-'+stage)
    await page.keyboard.up('q')
    await page.keyboard.press('v')
    // Only accelerate the battles here. Separate tests exercise the real attack inputs.
    for (let index=0;index<4;index++) {
      await page.waitForFunction(i=>crossingReview.game.crossing.index===i,index)
      await walk()
      const check=await page.evaluate(()=>{
        const g=crossingReview.game
        const living=g.enemies.filter(e=>e.hp>0)
        const spawns=living.map(e=>[e.kind,+e.home.x.toFixed(2),+e.home.z.toFixed(2),g.physics.enemySpawn(e.home.x,e.home.z,e.spec.r)])
        return {name:g.crossing.current.label,spawns}
      })
      console.log(check.name,JSON.stringify(check.spawns))
      assert.ok(check.spawns.every(a=>a[3]))
      if(index===3){
        await page.waitForFunction(()=>crossingReview.game.enemies.some(e=>e.state==='intro' && e.phase>.56))
        await shot('boss-'+stage)
        await page.waitForFunction(()=>crossingReview.game.enemies.some(e=>e.state==='chase'))
        const arrival=await page.evaluate(()=>{
          const {game:g,camera}=crossingReview
          const boss=g.enemies.find(e=>e.hp>0)
          return {events:g.events.filter(e=>e.name==='boss-arrival' && e.id===boss.id).length,
            distance:camera.camera.position.distanceTo(boss.pos)}
        })
        console.log('boss arrival',arrival)
        assert.equal(arrival.events,1)
        assert.ok(arrival.distance>6)
      }else await page.waitForTimeout(100)
      await page.evaluate(()=>{
        const g=crossingReview.game
        for(const e of g.enemies.filter(e=>e.hp>0)){
          const point=e.pos.clone()
          point.y+=.82
          const axis=point.clone().set(1,0,0)
          g.damage(e,999,4,{point,sweep:g.heroSweep,cut:{point,normal:axis,direction:axis}},false)
        }
      })
    }
    if (stage<4) await walk(true)
    await page.locator('#ui.mode-won').waitFor({state:'visible'})
    await page.waitForTimeout(520)
    await shot('rest-'+stage)
    const save=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key)
    assert.equal((await save()).phase,stage===4?'clear':'fire')
    if(stage===4)break
    const fire=id=>page.locator('[data-id="'+id+'"]').click()
    await fire('level')
    await fire(['mirror','step','moon','tide'][stage])
    assert.equal(await page.locator('[data-id="chain"]').count(),0)
    const weapon=process.env.WINDTRACE_KIT?.split(',')[stage] || ['reed','rime','petal','dusk'][stage]
    await fire(weapon)
    assert.equal((await save()).arms,weapon)
    const pos=()=>page.evaluate(()=>crossingReview.game.physics.pos.toArray())
    const before=await pos()
    await fire('advance')
    const after=await pos()
    const displacement=Math.hypot(...after.map((n,i)=>n-before[i]))
    camps.push({before,after,displacement})
    assert.ok(displacement<.3)
  }
  assert.deepEqual(errors,[])
} finally {
  console.log('errors',errors)
  await writeFile(output+'/report.json',JSON.stringify({errors,stages,camps,walks},null,2))
  await browser.close()
}
