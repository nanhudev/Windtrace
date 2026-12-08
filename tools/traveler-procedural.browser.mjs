import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { launch } from './browser.mjs'
import { mountReview } from './traveler-qa-vite.mjs'

const dir=process.env.WINDTRACE_TRAVELER_QA_DIR || 'QA/procedural-traveler'
await mkdir(dir,{recursive:true})
const origin=process.env.WINDTRACE_URL || 'http://127.0.0.1:4187'
const artOnly=process.env.WINDTRACE_TRAVELER_ART_ONLY==='1'
const {browser,page}=await launch(artOnly?{width:920,height:620}:{width:1200,height:760})
const vite=process.env.WINDTRACE_QA_MIDDLEWARE==='1'?await mountReview(page,origin):undefined
const errors=[],requests=new Set(),report={errors}
page.on('pageerror',e=>errors.push(e.message))
page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
page.on('request',r=>{if(r.url().startsWith(origin))requests.add(r.url().slice(origin.length))})
const frame=name=>page.screenshot({path:dir+'/'+name+'.jpg',type:'jpeg',quality:92,timeout:60000})
try {
  await page.addInitScript(()=>localStorage.setItem('windtrace.opening.seen.v1','1'))
  if (!artOnly) {
    await page.goto(origin)
    await page.locator('#loading').waitFor({state:'hidden',timeout:90000})
    await page.evaluate(async()=>{
      const {Film}=await import('/tools/traveler-qa-entry.mjs')
      const render=Film.prototype.render
      Film.prototype.render=function(scene,camera,...params){
        const calls={}
        const fp=scene.getObjectByName('first-person-rig')
        for(const key of ['draws','triangles'])calls[key]=0
        scene.traverseVisible(node=>{
          if(node.parent?.name!=='TravelerDrawPackets')return
          node.onAfterRender=(_renderer,_scene,active)=>{
            if(active!==camera)return
            calls.draws++
            calls.triangles+=node.geometry.index.count/3
          }
        })
        const result=render.call(this,scene,camera,...params)
        window.drawEvidence={...calls,fp:fp?.visible&&fp.parent===camera,ops:this.renderer.info.render.calls}
        return result
      }
    })
    await page.waitForFunction(()=>window.drawEvidence?.draws>0,null,{timeout:35000})
    await frame('01-title')
    report.title=await page.evaluate(()=>drawEvidence)
    await page.locator('[data-action="start"]').click({timeout:45000})
    await page.keyboard.press('F3')
    await page.keyboard.press('v')
    await page.waitForFunction(()=>window.drawEvidence?.fp,null,{timeout:45000})
    await page.keyboard.press('r')
    await page.waitForTimeout(740)
    await page.keyboard.down('q')
    await page.waitForTimeout(310)
    await frame('10-first-person-f3')
    report.firstPerson=await page.evaluate(()=>drawEvidence)
    await page.keyboard.up('q')

  }

  await page.goto(origin+'/?qa=traveler',{waitUntil:'domcontentloaded'})
  await page.locator('#loading').waitFor({state:'hidden',timeout:90000})
  await page.locator('[data-action="continue"], [data-action="start"]').first()
    .evaluate(button => button.click())
  await page.addStyleTag({content:'#hud{visibility:hidden}'})
  await page.evaluate(async(artOnly)=>{
    const {PerspectiveCamera,Vector3,height}=await import('/tools/traveler-qa-entry.mjs')
    const {g,step,render,film}=travelerReview
    g.start(817);step(5)
    const camera=new PerspectiveCamera(37,innerWidth/innerHeight,.08,300)
    const aim=new Vector3(),point=new Vector3(),foot=new Vector3(),normal=new Vector3()
    const hero=g.hero
    if(artOnly) film.setAdaptiveScale(.72)
    const sideframes={front:[-.23,1.51,1.83,1.38],rear:[2.62,1.52,3.8,1.04],
      side:[1.53,1.50,3.96,1.03],low:[.23,.79,1.9,1.42]}
    const n=hero.nodes
    function clearance() {
      n.Sheath.updateWorldMatrix(true,true)
      let distance=Infinity
      for (const mesh of ['SayaFittings','SayaShell'].map(name=>n.Sheath.getObjectByName(name))) {
        const source=mesh.geometry.attributes.position
        for(let i=0;i<source.count;i++) {
          if(source.getY(i)>-.84)continue
          point.fromBufferAttribute(source,i).applyMatrix4(mesh.matrixWorld)
          const ground=g.physics.footGround(foot.copy(point),normal,hero.root.position.y)
            ? foot.y : height(point.x,point.z)
          distance=Math.min(distance,point.y-ground)
        }
      }
      return distance
    }
    window.artProof={
      view(key){
        const [angle,y,d,a]=sideframes[key]
        hero.root.localToWorld(camera.position.set(Math.sin(angle)*d,y,Math.cos(angle)*d))
        aim.copy(hero.root.position);aim.y+=a
        camera.lookAt(aim);camera.updateMatrixWorld()
        let count=0, triangles=0
        for(const mesh of hero.batch.display.children)mesh.onAfterRender=(_r,_s,active)=>{
          if(active!==camera)return
          count++;triangles+=mesh.geometry.index.count/3
        }
        render(camera)
        const image=artOnly?film.canvas.toDataURL('image/jpeg',.91).split(',')[1]:null
        return {count,triangles,clearance:clearance(),image}
      },
      actorFloor(){
        let smallest=Infinity, worst=''
        const p=g.physics.pos.clone()
        for(let i=0;i<240;i++) {
          const t=i/60
          p.set(Math.sin(t*.6)*18,height(Math.sin(t*.6)*18,5-t*5)+.036,5-t*5)
          const pose=i<30?'idle':i<102?'walk':i<147?'dodge':i<201?'stagger':'guard'
          if(pose==='stagger')hero.recoil(new Vector3(.72,0,-.29),.42)
          hero.update(1/60,p,Math.sin(t)*1.26,pose==='walk'?8:pose==='dodge'?12:0,
            true,0,pose, i%38/38,0,Math.sin(t)*.76,0)
          const d=clearance()
          if(d<smallest) {smallest=d;worst=pose}
        }
        g.start(817);step(4)
        return {smallest,worst,samples:240}
      },
      hurt(){
        const p=g.physics.pos.clone()
        hero.recoil(new Vector3(.4,.05,-.55),3.1)
        for(let i=0;i<16;i++)hero.update(1/60,p,g.physics.facing,0,true,0,'stagger',i/20)
      }
    }
  },artOnly)
  report.slope=await page.evaluate(()=>artProof.actorFloor())
  report.frames={}
  async function shot(view,name) {
    const {image,...sample}=await page.evaluate(view=>artProof.view(view),view)
    if (image) await writeFile(dir+'/'+name+'.jpg',Buffer.from(image,'base64'))
    else await frame(name)
    report.frames[name]=sample
    console.log(name,JSON.stringify(sample))
  }
  await shot('front','02-title-close')
  if (!artOnly) await shot('low','03-hood-low')
  await shot('rear','04-rear-idle')
  await shot('side','05-saya-idle')
  await page.keyboard.down('w')
  await page.evaluate(()=>travelerReview.step(55))
  await shot('rear','06-rear-running')
  await page.keyboard.press('Shift')
  await page.evaluate(()=>travelerReview.step(23))
  assert.equal(await page.evaluate(()=>travelerReview.g.hero.lastPose),'dodge')
  await shot('rear','07-wind-step')
  await shot('side','07b-wind-step-side')
  await page.keyboard.up('w')
  await page.evaluate(()=>{travelerReview.g.start(817);travelerReview.step(5)})
  await page.keyboard.down('w')
  await page.evaluate(()=>travelerReview.step(50))
  const beforeTurn=await page.evaluate(()=>travelerReview.g.physics.facing)
  await page.keyboard.up('w')
  await page.keyboard.down('a')
  await page.evaluate(()=>travelerReview.step(34))
  const afterTurn=await page.evaluate(()=>travelerReview.g.physics.facing)
  await page.keyboard.up('a')
  report.turn=Math.abs(Math.atan2(Math.sin(afterTurn-beforeTurn),Math.cos(afterTurn-beforeTurn)))
  assert.ok(report.turn>.50)
  await shot('rear','07c-running-turn')
  await page.evaluate(()=>artProof.hurt())
  await shot('side','08-saya-recoil')
  await page.evaluate(()=>{travelerReview.g.start(817);travelerReview.step(7)})
  await page.keyboard.press('r')
  await page.evaluate(()=>travelerReview.step(16))
  await shot('side','09-draw')
  await page.evaluate(()=>travelerReview.step(24))
  await page.keyboard.down('q')
  await page.evaluate(()=>travelerReview.step(16))
  await shot('rear','11-rear-guard')
  await page.keyboard.up('q')
  const step=n=>page.evaluate(n=>travelerReview.step(n),n)
  const reset=()=>page.evaluate(()=>{travelerReview.g.start(817);travelerReview.step(5)})
  const view=page.viewportSize()
  const attack=()=>page.mouse.click(view.width/2,view.height/2)
  const swordState=()=>page.evaluate(()=>{
    const {g}=travelerReview
    return {stage:g.sword.stage,phase:g.sword.phase,move:g.sword.move,carry:g.hero.carry.state,
      sheath:g.hero.carry.phase}
  })

  await reset()
  await attack()
  await step(18)
  report.iai=await swordState()
  const iaiStage=await page.evaluate(async()=>(await import('/src/core/config.ts')).IAI_STAGE)
  assert.equal(report.iai.move,iaiStage)
  await shot('side','12-iai-side')
  await shot('rear','13-iai-rear')

  await reset()
  await page.keyboard.press('r')
  await step(38)
  await attack()
  const captured=new Set(), queued=new Set()
  for(let i=0;i<80&&captured.size<3;i++){
    await step(2)
    const {stage,phase}=await swordState()
    if(stage<0||stage>2)continue
    if(phase>=.32&&!captured.has(stage)){
      await shot(stage===1?'side':'rear','14-cut-'+(stage+1))
      captured.add(stage)
    }
    if(stage<2&&phase>=.46&&!queued.has(stage)){
      await attack()
      queued.add(stage)
    }
  }
  report.chain=[...captured]
  assert.deepEqual(report.chain,[0,1,2])

  await reset()
  await page.keyboard.press('r')
  await step(38)
  await page.keyboard.press('r')
  await step(42)
  report.sheathing=await swordState()
  assert.equal(report.sheathing.carry,'sheathing')
  await shot('side','15-sheathing-side')
  await shot('rear','16-sheathing-rear')
  await step(85)
  assert.equal((await swordState()).carry,'sheathed')
  await page.evaluate(()=>{travelerReview.g.start(817,true);travelerReview.step(5)})
  const flash=await page.evaluate(()=>{
    const {g,step}=travelerReview
    for(let i=0;i<1440;i++){
      step(1)
      if(g.enemies[0]?.flash)return true
    }
    return false
  })
  assert.ok(flash,'the practice opponent must cue a real attack')
  await page.keyboard.press('q')
  report.parry=await page.evaluate(()=>{
    const {g,step}=travelerReview
    for(let i=0;i<38&&g.parries===0;i++)step(1)
    return {count:g.parries,hp:g.hp}
  })
  assert.ok(report.parry.count>0)
  await shot('front','17-parry')
  assert.equal([...requests].filter(x=>/traveler[.]glb/i.test(x)).length,0)
  assert.deepEqual(errors,[])
  assert.ok(report.slope.smallest>=.15,JSON.stringify(report.slope))
  if(report.firstPerson) assert.ok(report.firstPerson.fp)
  for(const sample of Object.values(report.frames)) {
    assert.ok(sample.count>0 && sample.count<=6,JSON.stringify(sample))
    assert.ok(sample.triangles<=18000,JSON.stringify(sample))
  }
} finally {
  report.glb=[...requests].filter(x=>x.includes('.glb'))
  report.travelerRequests=report.glb.filter(x=>x.includes('traveler.glb')).length
  await writeFile(dir+'/checks.json',JSON.stringify(report,null,2))
  console.log(JSON.stringify(report,null,2))
  await browser.close()
  await vite?.close()
}
