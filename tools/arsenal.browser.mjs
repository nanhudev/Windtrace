import { launch, url } from './browser.mjs'
import { mkdir,writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const output='.runtime/arsenal'
await mkdir(output,{recursive:true})
const {browser,page}=await launch({width:1200,height:720})
const errors=[],hits=[]
page.on('pageerror',e=>errors.push(e.stack))
page.on('console',m=>{if(m.type()==='error'||/Shader Error|INVALID_OPERATION/.test(m.text()))errors.push(m.text())})
page.setDefaultTimeout(30000)
try {
  await page.goto(url)
  for(const kit of ['katana','reed','rime','petal','dusk','chain']){
    await page.evaluate(arms=>{
      localStorage.setItem('windtrace.preferences.v1',JSON.stringify({quality:1,lookMode:'drag',muted:true}))
      const stage=Math.max(0,['katana','reed','rime','petal','dusk'].indexOf(arms))
      localStorage.setItem('windtrace.passage.v1',JSON.stringify({stage,phase:'fight',seed:128,arms,heir:arms==='chain'?'chain':undefined,
        arts:[],level:1,kills:0,parries:0,seconds:0,rev:0}))
    },kit)
    await page.goto(url+'/?journey=1&qa=journey&kit='+kit)
    await page.waitForFunction(()=>window.crossingReview?.game.mode==='play')
    await page.keyboard.press('r')
    await page.waitForFunction(()=>crossingReview.game.hero.carry.state==='drawn')
    const before=await page.evaluate(kit=>{
      // Only stage the sparring partner. Inputs, animation, sweep and damage
      // use the running game, including flight time for the ranged module.
      const g=crossingReview.game,p=g.physics.pos,e=g.enemies[0]
      if(g.hero.weaponModule.id!==kit) throw Error('unexpected equipped kit: '+g.hero.weaponModule.id)
      const range=kit==='petal'?6:kit==='chain'?1.98:1.33
      e.pos.copy(p);e.pos.z-=range
      e.pos.y=g.physics.height(e.pos.x,e.pos.z)
      e.home.copy(e.pos)
      e.wake()
      g.physics.facing=Math.PI;g.input.yaw=0
      return {kit:g.hero.weaponModule.id,range,hp:e.hp}
    },kit)
    assert.equal(before.kit,kit)
    await page.mouse.click(737,409)
    const connected=await page.waitForFunction(()=>crossingReview.game.hits>0,null,{timeout:3500}).then(()=>true,()=>false)
    const result=await page.evaluate(()=>{
      const g=crossingReview.game,e=g.enemies[0]
      return {hp:e.hp,hits:g.hits,carry:g.hero.carry.state,state:e.state,range:e.pos.distanceTo(g.physics.pos)}
    })
    console.log(kit,JSON.stringify({before,result}))
    hits.push({before,result,connected})
    await page.screenshot({path:output+'/'+kit+'.jpg',quality:91})
    await page.keyboard.down('q')
    await page.keyboard.press('v')
    await page.waitForTimeout(370)
    await page.screenshot({path:output+'/guard-'+kit+'.jpg',quality:91})
    await page.keyboard.up('q')
  }
  assert.deepEqual(errors,[])
  assert.ok(hits.every(h=>h.connected && h.result.hp<h.before.hp))
} finally {
  await writeFile(output+'/report.json',JSON.stringify({errors,hits},null,2))
  await browser.close()
}
