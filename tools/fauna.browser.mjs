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
const {browser,page} = await launch({width:800,height:450})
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
  await page.waitForFunction(()=>!!window.faunaAudit,{timeout:60000})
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
    for(let i=0;i<65;i++)fauna.update(1/60,new T.Vector3(-3,0,-3),true)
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
