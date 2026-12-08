import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { launch,url } from './browser.mjs'

const dir='QA/traveler'
await mkdir(dir,{recursive:true})
const {browser,page}=await launch({width:1068,height:650})
const errors=[],cases=[]
page.on('pageerror',e=>errors.push(e.message))
page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
const check=(name,pass,detail)=>cases.push({name,pass:Boolean(pass),detail})
const evaluate=fn=>page.evaluate(fn)
const advance=n=>page.evaluate(n=>window.travelerReview.step(n),n)
const frame=async(view,name)=>{
  await page.evaluate(view=>window.travelerReview.render(view),view)
  await page.screenshot({path:dir+'/'+name+'.jpg',type:'jpeg',quality:91})
}
const state=()=>evaluate(()=>{const {g}=travelerReview;return {state:g.hero.carry.state,quiet:g.hero.carry.quiet,age:g.hero.carry.age,phase:g.hero.carry.phase,move:g.sword.move,guard:g.sword.guardLeft,engaged:g.fighting,p:g.physics.pos.toArray(),yaw:g.input.yaw}})
const reset=()=>evaluate(()=>{travelerReview.g.start(817);travelerReview.step(1)})
const left=()=>page.mouse.click(535,322)
const log={}
try{
  await page.goto(url+'/?qa=traveler')
  await page.locator('#loading').waitFor({state:'hidden',timeout:90000})
  await page.locator('[data-action="start"]').click()
  await advance(5)
  await frame('back','01-exploration')
  await page.keyboard.down('w')
  const approach=await evaluate(()=>{
    const {g,step}=travelerReview
    const arm=g.hero.nodes.ArmR.quaternion.clone(),hem=g.hero.nodes.CapeOuter.geometry.attributes.position
    const rest=Array.from(hem.array)
    let armSwing=0,flight=0,diff=0,pin=0
    for(let i=0;i<139;i++){
      step(1);armSwing=Math.max(armSwing,arm.angleTo(g.hero.nodes.ArmR.quaternion))
      if(i%6===0){g.hero.traveler.fabric.present()
        for(let k=0;k<hem.count;k++){const o=k*3,d=Math.hypot(hem.getX(k)-rest[o],hem.getY(k)-rest[o+1],hem.getZ(k)-rest[o+2]);if(k<65)pin=Math.max(pin,d);else if(k>26*65)diff=Math.max(diff,d)}}
      if(g.hero.carry.state!=='sheathed')flight++
    }
    return {armSwing,diff,pin,flight,engaged:g.fighting}
  })
  await page.keyboard.up('w')
  check('Run into a live camp with the blade docked and the shoulders free',approach.engaged&&approach.flight===0&&approach.armSwing>.36,approach)
  check('Pinned collar and independently displaced hem',approach.pin<.003&&approach.diff>.10,approach)
  await frame('back','02-running')
  await page.keyboard.press('Space');await advance(18)
  await frame('back','03-airborne')
  await reset();await left();await advance(1)
  const iai=await state()
  check('Sheathed LMB enters the iai on its input tick',iai.state==='drawing'&&iai.move===4,iai)
  await advance(18);await frame('sword','04-iai')
  await advance(36);await page.keyboard.press('q');await advance(6)
  const guard=await evaluate(()=>{const n=travelerReview.g.hero.nodes, p=travelerReview.g.hero.base.clone(),q=p.clone();return {left:n.HandL.getWorldPosition(p).distanceTo(n.TsukaRear.getWorldPosition(q)),guard:travelerReview.g.sword.guardLeft}})
  check('Q raises a live two-handed guard',guard.guard>0&&guard.left<.18,guard)
  await frame('front','05-guard')
  await reset();await page.keyboard.press('r');await advance(32)
  const timer=await evaluate(()=>{
    const {g,step}=travelerReview
    while(g.hero.carry.state==='drawing')step(1)
    let ticks=0;const before=g.hero.carry.quiet
    while(g.hero.carry.state==='drawn'&&ticks<850){step(1);ticks++}
    return {quiet:before+ticks/120,state:g.hero.carry.state}
  })
  check('Automatic sheath starts exactly on the seven-second boundary',timer.state==='sheathing'&&Math.abs(timer.quiet-7)<1e-6,timer)
  log.sheath=await evaluate(()=>{
    const {g,step}=travelerReview,n=g.hero.nodes
    let minBody=Infinity,axisError=0,dockLength=0,clearance=Infinity,worst=null,handError=0,freeHand=0
    const p=g.hero.base.clone(),local=p.clone()
    const samples=[]
    for(let i=0;i<104;i++){
      const c=g.hero.carry
      if(c.state==='sheathing'){
        for(let t=0;t<=1;t+=.04){
          p.lerpVectors(g.hero.base,g.hero.tip,t)
          n.Chest.worldToLocal(local.copy(p))
          if(local.y>-.12 && local.y<.31){const d=Math.hypot(local.x/.165,local.z/.112);if(d<minBody){minBody=d;worst={phase:c.phase,t,p:local.toArray()}}}
        }
        if(c.phase<.52)freeHand=Math.max(freeHand,n.HandR.getWorldPosition(p).distanceTo(n.Weapon.getWorldPosition(local)))
        if(c.phase>.52&&c.phase<.86){
          axisError=Math.max(axisError,Math.hypot(n.Weapon.position.x,n.Weapon.position.z))
          dockLength+=Number(n.Weapon.parent===n.Sheath)
          handError=Math.max(handError,n.HandR.getWorldPosition(p).distanceTo(n.Weapon.getWorldPosition(local)))
          n.Sheath.worldToLocal(local.copy(g.hero.tip))
          clearance=Math.min(clearance,local.y-(-1.074))
        }
        if(i%9===0)samples.push([+c.phase.toFixed(3),+g.hero.scabbard.sliding.toFixed(3)])
      }
      step(1)
    }
    return {minBody,worst,axisError,dockLength,clearance,handError,freeHand,samples,events:g.events.slice(-5),seated:g.hero.carry.state}
  })
  check('Body clearance, single-axis insertion and seated guard',log.sheath.minBody>.99&&log.sheath.axisError<.0001&&log.sheath.dockLength>=28&&log.sheath.clearance>=0&&log.sheath.seated==='sheathed',log.sheath)
  const cuts=await evaluate(()=>{
    const {g,step}=travelerReview
    g.start(817);step(2)
    const n=g.hero.nodes
    const marker=n.CapeOuter.geometry.attributes.position
    const at=(array,index)=>[array[3*index],array[3*index+1],array[3*index+2]]
    const hem=27*65+32
    const take=()=>{g.hero.traveler.fabric.present();return at(marker.array,hem)}
    const dist=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]))
    let peak=0,maxRotationStep=0
    const q=n.Chest.quaternion.clone()
    g.input.jump++
    const start=g.physics.pos.y,silk=take()
    let airSilk=0,landSilk=0,landed=false
    for(let i=0;i<150;i++){
      step(1);peak=Math.max(peak,g.physics.pos.y-start)
      const diff=dist(silk,take())
      if(!g.physics.grounded)airSilk=Math.max(airSilk,diff)
      if(g.physics.land>.04){landed=true;landSilk=Math.max(landSilk,diff)}
      maxRotationStep=Math.max(maxRotationStep,q.angleTo(n.Chest.quaternion));q.copy(n.Chest.quaternion)
    }
    return {peak,landed,airSilk,landSilk,maxRotationStep}
  })
  check('Jump and landing couple distinct cloth states to the body',cuts.peak>1&&cuts.landed&&cuts.airSilk>.05&&cuts.landSilk>.04&&cuts.maxRotationStep<.18,cuts)
  const cancels=[]
  for(const at of [.03,.22,.49,.64,.83,.94]){
    await reset();await page.keyboard.press('r');await advance(38)
    await page.keyboard.press('r');await advance(Math.round(.85*120*at))
    const before=await state()
    await left();await advance(1)
    const after=await state()
    cancels.push({at,before:before.state,after:after.state,move:after.move})
  }
  check('All six interrupted phases enter iai within one input tick',cancels.every(s=>s.before==='sheathing'&&s.after==='drawing'&&s.move===4),cancels)
  await reset();await page.keyboard.press('r');await advance(35)
  const chain=[]
  for(let i=0;i<165;i++){
    const v=await evaluate(()=>{const {g}=travelerReview,n=g.hero.nodes,p=g.hero.base.clone(),q=p.clone();return {stage:g.sword.stage,phase:g.sword.phase,modelYaw:g.hero.model.rotation.y,grip:n.TsukaRear.getWorldPosition(p).distanceTo(n.HandL.getWorldPosition(q)),z:g.physics.pos.z,hip:n.Pelvis.rotation.y,chest:n.Chest.rotation.y}})
    if(i===0||(v.stage>=0&&v.stage<2&&v.phase>.46&&v.phase<.53))await left()
    if(v.stage>=0)chain.push(v)
    if(v.stage===2&&v.phase>.40&&v.phase<.42)await frame('sword','06-finisher')
    await advance(1)
  }
  const active=chain.filter(v=>v.stage===2&&v.phase>.33&&v.phase<.60)
  const chainStats={stages:[...new Set(chain.map(v=>v.stage))],advance:5-Math.min(...chain.map(v=>v.z)),yaw:Math.max(...chain.map(v=>Math.abs(v.modelYaw))),backHand:Math.max(...active.map(v=>v.grip)),hips:Math.max(...chain.map(v=>v.hip))-Math.min(...chain.map(v=>v.hip))}
  check('Three distinct grounded cuts, forward root motion and two hands on the finisher',chainStats.stages.length===3&&chainStats.advance>1.45&&chainStats.yaw<.1&&chainStats.backHand<.18&&chainStats.hips>.32,chainStats)
  const unlocked=await evaluate(()=>{const {g}=travelerReview;g.input.setActive(false);g.input.active=true;g.input.locked=false;const y=g.input.yaw;document.dispatchEvent(new MouseEvent('mousemove',{movementX:140,movementY:5,bubbles:true}));return {same:y===g.input.yaw,selection:getComputedStyle(document.body).userSelect}})
  check('Unlocked hover leaves the camera steady and text unselectable',unlocked.same&&unlocked.selection==='none',unlocked)
  check('WebGL programs link and the browser reports zero errors',errors.length===0,errors)
  const result={passed:cases.filter(c=>c.pass).length,total:cases.length,cases}
  await writeFile(dir+'/checks.json',JSON.stringify(result,null,2))
  for(const c of cases)console.log(c.pass?'PASS':'FAIL',c.name,JSON.stringify(c.detail))
  assert.equal(result.passed,result.total)
} finally {await browser.close()}
