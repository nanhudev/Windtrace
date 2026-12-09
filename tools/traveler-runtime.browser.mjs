import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { preview } from 'vite'
import { launch } from './browser.mjs'

// Invoke after `npm run build`. WINDTRACE_URL may also name the deployed site.
const remote = process.env.WINDTRACE_URL
const server = remote ? null : await preview({ configFile:false, build:{outDir:process.env.WINDTRACE_DIST || 'dist'}, preview:{host:'127.0.0.1', port:0} })
const base = remote?.replace(/\/$/,'') || 'http://127.0.0.1:' + server.httpServer.address().port
const output = process.env.WINDTRACE_CASE_DIR || '.runtime/traveler-runtime'
const maps = (process.env.WINDTRACE_RUNTIME_MAPS || 'main,shrine,desert,snow,ash').split(',')
await mkdir(output,{recursive:true})
const {browser,page} = await launch({width:800,height:500})
const report = { chromium:browser.version(), pages:{}, errors:[], travelerGlbRequests:[], modelAndTextureRequests:[] }
page.setDefaultTimeout(120000)
page.on('pageerror',e => report.errors.push(e.message))
page.on('console',m => {if (m.type() === 'error' || /shader error|INVALID_(ENUM|VALUE|OPERATION)/i.test(m.text())) report.errors.push(m.text())})
page.on('request',r => {
  const path = new URL(r.url()).pathname
  if (/\.(png|glb)$/i.test(path)) report.modelAndTextureRequests.push(path)
  if (/traveler\.glb/i.test(path)) report.travelerGlbRequests.push(path)
})
page.on('response',r => {if (r.status() >= 400) report.errors.push(r.status()+' '+r.url())})
await page.addInitScript(() => {
  if (!/^https?:$/i.test(location.protocol)) return
  localStorage.setItem('windtrace.introSeen.v1','1')
  localStorage.setItem('windtrace.preferences.v1',JSON.stringify({quality:1,resolutionScale:.8,lookMode:'drag',autoOpening:false,muted:true}))
  const inspector = window.__THREE_DEVTOOLS__ = new EventTarget()
  // Only passively observe the submitted meshes. Production code, frame scheduling,
  // the first-person camera and its child nodes use the normal game entry point.
  inspector.addEventListener('observe', ({detail:scene}) => {
    if (!scene.isScene) return
    const wrapped = new WeakSet()
    const before = scene.onBeforeRender, after = scene.onAfterRender
    let sample = null, frame = 0
    scene.onBeforeRender = function(renderer, world, camera, ...args) {
      before.call(this,renderer,world,camera,...args)
      if (!camera.isPerspectiveCamera || !scene.getObjectByName('first-person-rig')) return
      sample = {frame:++frame, firstPerson:false, submitted:[], triangles:0}
      scene.traverseVisible(part => {
        if (part.name === 'first-person-rig') sample.firstPerson = true
        if (part.parent?.name !== 'TravelerDrawPackets' || !part.isMesh || wrapped.has(part)) return
        wrapped.add(part)
        const observed = part.onAfterRender
        part.onAfterRender = function(renderer, world, camera, geometry, ...args) {
          observed.call(this,renderer,world,camera,geometry,...args)
          if (sample && camera.isPerspectiveCamera) {
            sample.submitted.push(this.name)
            sample.triangles += geometry.index.count / 3
          }
        }
      })
    }
    scene.onAfterRender = function(renderer, world, camera, ...args) {
      after.call(this,renderer,world,camera,...args)
      if (!sample || !camera.isPerspectiveCamera) return
      sample.glError = renderer.getContext().getError()
      window.travelerSubmission = sample
      sample = null
    }
  })
})
async function submission(firstPerson, previous = 0) {
  const found = await page.waitForFunction(({fp,previous}) => {
    const s = window.travelerSubmission
    return s?.frame > previous && s.firstPerson === fp && s.submitted.length > 0 && s
  },{fp:firstPerson,previous})
  const s = await found.jsonValue()
  assert.equal(s.glError,0)
  assert.ok(s.submitted.length <= 4, JSON.stringify(s))
  assert.equal(s.submitted.includes('TravelerViewSleeves'),firstPerson)
  assert.equal(s.submitted.includes('TravelerBody'),!firstPerson)
  assert.equal(s.submitted.includes('TravelerDrapery'),!firstPerson)
  return s
}
try {
  for (const name of maps) {
    const path = name === 'main' ? '/' : '/map-game.html?__map_lab=' + name
    await page.goto(base + path,{waitUntil:'domcontentloaded'})
    await page.locator('#loading').waitFor({state:'hidden'})
    const entry = report.pages[name] = {title:await submission(false)}
    await page.locator('[data-action="continue"], [data-action="start"]').first().evaluate(button => button.click())
    await page.locator('#hud').waitFor({state:'visible'})
    await page.keyboard.press('F3')
    await page.keyboard.press('r')
    await page.waitForFunction(() => /\bdrawn\b/.test(document.querySelector('#debug')?.innerText || ''))
    await page.keyboard.press('v')
    await page.keyboard.down('q')
    await page.waitForFunction(() => /\bguard\b/.test(document.querySelector('#debug')?.innerText || ''))
    entry.first = await submission(true,entry.title.frame)
    assert.equal(entry.first.submitted.length,3)
    if (name === 'main' || name === 'shrine') await page.screenshot({path:join(output,name+'-first-person.jpg'),type:'jpeg',quality:91})
    await page.keyboard.up('q')
    await page.keyboard.press('v')
    entry.third = await submission(false,entry.first.frame)
    if (name === 'shrine' || name === 'desert') {
      await page.keyboard.press('F3')
      await page.screenshot({path:join(output,name+'-cloak.jpg'),type:'jpeg',quality:91})
    }
    console.log(name,JSON.stringify(entry))
  }
  assert.deepEqual(report.errors,[])
  assert.deepEqual(report.travelerGlbRequests,[])
  assert.deepEqual(report.modelAndTextureRequests,[])
  report.passed = true
} finally {
  await writeFile(join(output,'runtime.json'),JSON.stringify(report,null,2))
  await browser.close()
  await server?.close()
}
