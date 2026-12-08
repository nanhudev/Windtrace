import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createServer } from 'vite'
import { launch } from './browser.mjs'

const output = process.env.WINDTRACE_FAUNA_FRAMES
if (output) await mkdir(output, {recursive:true})
const server = await createServer({
  server:{host:'127.0.0.1',port:4271,strictPort:true},
  plugins:[{
    name:'enemy-fauna-audit',
    enforce:'pre',
    transform(code,id) {
      if (!id.endsWith('/src/main.ts')) return
      return code.replace(/  titleView\(0\)/, `  titleView(0)
  const test = window.faunaAudit = { game, film, fauna, T, held:false, camera:null }
  const tick = game.tick.bind(game)
  const render = film.render.bind(film)
  game.tick = (dt) => { if (!test.held) tick(dt) }
  film.render = (scene, camera, ...rest) => {
    if (test.subject) {
      game.hero.batch.display.visible=false
      for (const e of game.enemies) {
        e.rig.root.visible=e===test.subject
        e.rig.batch.display.visible=e===test.subject
      }
    }
    render(scene,test.camera ?? camera,...rest)
    if(test.capture) {
      const resolve=test.capture
      test.capture=null
      resolve(film.canvas.toDataURL('image/jpeg',.94))
    }
  }
  test.step = () => tick(TUNE.step)`)
    }
  }]
})
await server.listen()
const software = process.env.WINDTRACE_SOFTWARE_GPU === '1'
const {browser,page} = await launch(software ? {width:480,height:270} : {width:800,height:450})
if (software) await page.addInitScript(() => {
  localStorage.setItem('windtrace.preferences.v1',JSON.stringify({quality:0,resolutionScale:.7}))
})
const errors = [], legacy = []
page.on('pageerror',error=>errors.push(error.message))
page.on('console',message=>{
  if (message.type()==='error' || /shader error|INVALID_(VALUE|OPERATION|ENUM)/i.test(message.text())) errors.push(message.text())
})
page.on('request',req=>{
  if (/\/(roamer|beast|guardian|duelist)\.glb(?:\?|$)/.test(req.url())) legacy.push(req.url())
})
try {
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/', {waitUntil:'domcontentloaded'})
  await page.waitForFunction(()=>!!window.faunaAudit,undefined,{timeout:90000})
  const start=()=>page.evaluate(()=>{
    const a=window.faunaAudit
    a.game.start(77331); a.held=true
  })
  await start()
  const posts=await page.evaluate(()=>{
    const {game}=window.faunaAudit
    return game.enemies.map(e=>({id:e.id,kind:e.kind,valid:game.physics.enemySpawn(e.home.x,e.home.z,e.spec.r)}))
  })
  assert.equal(posts.length,13)
  assert.deepEqual(posts.filter(e=>e.kind==='wisp').map(e=>e.id),[9,12])
  assert.ok(posts.every(e=>e.valid),JSON.stringify(posts))
  const results=await page.evaluate(async ()=>{
    const {game:g,T,step,fauna}=window.faunaAudit
    const {meadowHabitats} = await import('/src/game/field.ts')
    const [roostX,roostZ] = meadowHabitats.flocks[0]
    const {decodeJourney}=await import('/src/flow/persistence.ts')
    const old=g.checkpoint()
    old.foes.push(0, 19)
    old.defeated.push(14)
    const saved=decodeJourney(old)
    const boss=g.enemies.find(e=>e.kind==='duelist')
    g.physics.reset(boss.pos.x,boss.pos.z+3.4)
    boss.wake()
    g.enemies.filter(e=>e!==boss).forEach(e=>{e.rig.root.visible=false})
    await new Promise(requestAnimationFrame)
    const bars=[...document.querySelectorAll('.boss-line,.enemy-meter')].filter(n=>!n.hidden).length

    const basis=new T.Matrix4(), a=new T.Vector3()
    const flock=fauna.birds.mesh
    fauna.update(1/60,new T.Vector3(60,0,60),false)
    flock.getMatrixAt(0,basis)
    const ground=a.setFromMatrixPosition(basis).y
    for(let i=0;i<65;i++)fauna.update(1/60,new T.Vector3(roostX,g.physics.height(roostX,roostZ),roostZ),true)
    flock.getMatrixAt(0,basis)
    const lift=a.setFromMatrixPosition(basis).y-ground

    g.start(77331)
    const roamer=g.enemies[0]
    g.physics.reset(roamer.pos.x-1.55,roamer.pos.z)
    roamer.wind()
    const from=roamer.pos.clone()
    roamer.take(6,1,0,3)
    const interrupted=roamer.state==='stagger' && !roamer.attackLive
    const flash=roamer.materialFlash
    for(let i=0;i<12;i++)step()
    const moved=from.distanceTo(roamer.pos)

    g.start(77331)
    for(const e of [...g.enemies])e.rig.dispose()
    g.enemies.length=0
    g.physics.reset(0,5)
    const wisp=g.spawn('wisp',0,-1.5)
    wisp.face=0
    wisp.wind()
    let input=false, reflected=false
    for(let i=0;i<430;i++) {
      step()
      if(!input && g.events.some(e=>e.name==='wind-arrow-cue')) {
        input=true
        for(const type of ['keydown','keyup']) document.dispatchEvent(new KeyboardEvent(type,{code:'KeyQ',bubbles:true,cancelable:true}))
      }
      if(wisp.hp<42) {reflected=g.events.some(e=>e.name==='reflect');break}
    }
    return {migrated:saved && [saved.foes.length, saved.foes[8], saved.foes[11]],bars,lift,interrupt:{interrupted,flash,moved},
      arrow:{input,reflected,damage:42-wisp.hp,hp:g.hp},fauna:[fauna.birds.mesh,fauna.insects.mesh,fauna.animals.mesh].every(m=>m.isInstancedMesh)}
  })
  assert.deepEqual(results.migrated,[13,0,19])
  assert.equal(results.bars,1)
  assert.ok(results.lift>1 && results.fauna,JSON.stringify(results))
  assert.ok(results.interrupt.interrupted && results.interrupt.flash>=.07 && results.interrupt.moved>.12,JSON.stringify(results))
  assert.deepEqual(results.arrow,{input:true,reflected:true,damage:27,hp:100})
  const ecology=await page.evaluate(async ()=>{
    const {meadowHabitats} = await import('/src/game/field.ts')
    const [roostX,roostZ] = meadowHabitats.flocks[0]
    const [bloomX,bloomZ] = meadowHabitats.blooms[0]
    const {game:g,fauna,T,step,film}=window.faunaAudit
    const press=code=>{
      for(const type of ['keydown','keyup'])
        document.dispatchEvent(new KeyboardEvent(type,{code,bubbles:true,cancelable:true}))
    }
    const matrix=new T.Matrix4(), point=new T.Vector3()
    const getY=wild=>{
      wild.birds.mesh.getMatrixAt(0,matrix)
      return point.setFromMatrixPosition(matrix).y
    }
    const counts = new T.Scene()
    const newWild = () => new fauna.constructor(counts)
    const fresh=()=>{
      g.start(77331)
      for(const e of g.enemies) e.rig.dispose()
      g.enemies.length=0
    }
    fresh()
    g.physics.reset(roostX,roostZ+1.7)
    const foe=g.spawn('roamer',roostX,roostZ)
    foe.pos.y=g.physics.height(foe.pos.x,foe.pos.z)
    foe.enter('broken',20)
    g.input.setControls('drag','both')
    const clashWild=newWild()
    let clashes=0
    g.onClash=at=>{ clashes++; clashWild.startle(at) }
    clashWild.update(1/60,g.physics.pos,false)
    const ground=getY(clashWild)
    g.input.canvas.dispatchEvent(new PointerEvent('pointerdown',{button:0}))
    window.dispatchEvent(new PointerEvent('pointerup',{button:0}))
    let rise=0
    const observer=new T.Vector3(60,0,60)
    for(let i=0;i<210;i++){
      step()
      clashWild.update(1/120,observer,true)
      rise=Math.max(rise,getY(clashWild)-ground)
    }
    fresh()
    g.input.yaw=0
    g.physics.reset(bloomX,bloomZ+1.85)
    const wild=newWild()
    wild.update(1/60,g.physics.pos,true)
    document.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyW',bubbles:true}))
    press('ShiftLeft')
    let motes=0
    for(let i=0;i<46;i++){
      step()
      wild.update(1/120,g.physics.pos,true,g.dodgeTime>0)
      motes=Math.max(motes,wild.bloom[0].lift)
    }
    document.dispatchEvent(new KeyboardEvent('keyup',{code:'KeyW',bubbles:true}))
    const gust=!!g.events.find(e=>e.name==='wind-step')

    // Render only one set of wildlife to count actual main-pass submissions.
    const scene=new T.Scene()
    const stand=new fauna.constructor(scene)
    const player=new T.Vector3(roostX,g.physics.height(roostX,roostZ),roostZ)
    stand.update(1/60,player,false)
    const camera=new T.PerspectiveCamera(50,1,.1,120)
    camera.position.copy(player).add(new T.Vector3(0,6,12))
    camera.lookAt(player)
    const renderer=film.renderer
    const before=renderer.info.autoReset
    renderer.info.reset()
    renderer.info.autoReset=true
    renderer.render(scene,camera)
    const draws=renderer.info.render.calls, triangles=renderer.info.render.triangles
    renderer.info.autoReset=before
    const begin=performance.now()
    for(let i=0;i<480;i++)stand.update(1/60,player,true,i%41<6,.3)
    const average=(performance.now()-begin)/480
    for(const group of [scene,counts])group.traverse(node=>{
      if(node.isInstancedMesh) {node.dispose();node.geometry.dispose();node.material.dispose()}
    })
    g.onClash=at=>fauna.startle(at)
    return {clashes,rise,gust,motes,draws,triangles,average}
  })
  assert.ok(ecology.clashes>0 && ecology.rise>1,JSON.stringify(ecology))
  assert.ok(ecology.gust && ecology.motes>.18,JSON.stringify(ecology))
  assert.equal(ecology.draws,3)
  assert.ok(ecology.triangles<37000,JSON.stringify(ecology))
  console.log(JSON.stringify(ecology))
  for (const kind of ['roamer','beast','guardian','duelist','wisp']) {
    const sample=await page.evaluate(kind=>{
      const audit=window.faunaAudit,{game:g,T}=audit
      g.start(77331)
      const e=g.enemies.find(e=>e.kind===kind)
      g.physics.reset(e.pos.x,e.pos.z+2.6)
      for(const other of g.enemies)other.rig.root.visible=other===e
      e.wake()
      e.face=0
      e.rig.carry.draw('alert')
      e.rig.carry.advance(1)
      e.pose(1/60,g.physics)
      const h=e.spec.h,cam=new T.PerspectiveCamera(47,innerWidth/innerHeight,.078,320)
      cam.position.copy(e.pos).add(new T.Vector3(h*.49,h*.86,Math.max(2.1,h*1.43)))
      cam.lookAt(e.pos.clone().add(new T.Vector3(0,h*.58,0)))
      audit.camera=cam
      audit.subject=e
      let meshes=0
      e.rig.model.traverse(node=>{if(node.isMesh)meshes++})
      return {kind,meshes}
    },kind)
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
    if(output) {
      const data=await page.evaluate(()=>new Promise(resolve=>{window.faunaAudit.capture=resolve}))
      await writeFile(join(output,kind+'.jpg'),Buffer.from(data.split(',')[1],'base64'))
    }
    assert.equal(await page.evaluate(()=>{const gl=window.faunaAudit.film.renderer.getContext();return gl.getError()}),0,kind)
    console.log(sample)
  }
  assert.deepEqual(legacy,[])
  assert.deepEqual(errors,[])
  console.log(JSON.stringify({posts,results,legacy,errors}))
} finally {
  await browser.close()
  await server.close()
}
