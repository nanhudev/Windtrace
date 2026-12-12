import { launch, url } from './browser.mjs'
import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const {browser,page}=await launch({width:1100,height:660})
const output='.runtime/road-play'
await mkdir(output,{recursive:true})
const errors=[]
page.on('pageerror',e=>errors.push(e.stack))
page.on('console',m=>{if(m.type()==='error'||/Shader Error|INVALID_OPERATION/.test(m.text()))errors.push(m.text())})
page.setDefaultTimeout(32000)
const shot=name=>page.screenshot({path:output+'/'+name+'.jpg',quality:91})
const state=()=>page.evaluate(()=>{
  const g=crossingReview.game
  return {hp:g.hp,stage:g.passage.stage,arm:g.hero.weaponModule.id,site:g.crossing.index,mode:g.mode,
    kills:g.kills,hits:g.hits,pos:g.physics.pos.toArray(),enemies:g.enemies.map(e=>({hp:e.hp,state:e.state}))}
})
const play=()=>page.waitForFunction(()=>window.crossingReview?.game.mode==='play')
const click=a=>page.locator('[data-action="'+a+'"]').first().click()
const journey=url+'/?journey=1&qa=journey'
try{
  await page.goto(url)
  await page.evaluate(()=>{
    localStorage.setItem('windtrace.preferences.v1',JSON.stringify({quality:1,lookMode:'drag',muted:true}))
    localStorage.setItem('windtrace.passage.v1',JSON.stringify({stage:0,phase:'fight',seed:128,arms:'katana',
      arts:[],level:1,kills:0,parries:0,seconds:0,rev:0}))
  })
  await page.goto(journey)
  await play()
  await page.keyboard.down('w')
  await page.keyboard.down('a')
  await page.waitForFunction(()=>crossingReview.game.physics.pos.x< -8.6)
  await page.keyboard.up('a')
  await page.waitForFunction(()=>crossingReview.game.physics.pos.z< -15.7)
  await page.keyboard.up('w')
  await page.keyboard.press('Tab')
  await page.waitForFunction(()=>crossingReview.game.enemies.some(e=>e.pos.distanceTo(crossingReview.game.physics.pos)<2.65))
  for(let i=0;i<35;i++){
    await page.mouse.click(620,321)
    await page.waitForTimeout(180)
    if(i===2)await shot('strike')
    const s=await state()
    if(s.kills===2||s.hp<=0)break
    if(s.kills===1 && !await page.evaluate(()=>Boolean(crossingReview.game.lock.target))) {
      await page.keyboard.press('Tab')
      await page.waitForTimeout(300)
    }
  }
  console.log('first battle',JSON.stringify(await state()))
  await shot('first-battle')
  assert.ok((await state()).hits>0)
  // Simulate reopening an existing save at a fire in a separate page load.
  await page.evaluate(()=>{
    localStorage.setItem('windtrace.passage.v1',JSON.stringify({stage:2,phase:'fire',seed:128,
      arms:'reed',arts:['mirror','step'],level:3,kills:22,parries:3,seconds:100,rev:9}))
  })
  await page.reload()
  await page.locator('.bonfire').waitFor()
  assert.equal(await page.locator('[data-id="dusk"]').count(),0)
  await page.locator('[data-id="petal"]').click()
  await page.reload()
  await page.locator('.bonfire').waitFor()
  assert.equal((await state()).arm,'petal')
  await page.locator('#loading').waitFor({state:'hidden'})
  await page.waitForTimeout(620)
  await shot('reload')
  await page.locator('[data-id="advance"]').click()
  await play()
  const after=await state()
  assert.ok(after.stage===3 && after.hp===112 && after.arm==='petal')
  // Check death without changing positions, damage, equipment or enemy AI.
  await page.keyboard.down('w')
  await page.waitForFunction(()=>crossingReview.game.fighting)
  await page.keyboard.up('w')
  await page.waitForFunction(()=>crossingReview.game.mode==='lost',null,{timeout:75000})
  await shot('death')
  await click('retry')
  await play()
  const retry=await state()
  console.log('retry',JSON.stringify(retry))
  assert.ok(retry.stage===3 && retry.hp===112 && retry.arm==='petal' && retry.kills===0 && retry.site===0)
  assert.deepEqual(errors,[])
  await writeFile(output+'/results.json',JSON.stringify({after,retry,errors},null,2))
} finally {
  console.log('errors',errors)
  await browser.close()
}
