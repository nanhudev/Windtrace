import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tsImport } from 'tsx/esm/api'
import { preview } from 'vite'
import { launch } from './browser.mjs'

const output = process.env.WINDTRACE_MAP_FRAMES
const [width, height] = (process.env.WINDTRACE_VIEWPORT || '960x540').split('x').map(Number)
const target = process.env.WINDTRACE_URL
const server = target ? null : await preview({ configFile: false, build: { outDir: process.env.WINDTRACE_DIST || 'dist' }, preview: { host: '127.0.0.1', port: 0 } })
const base = target?.replace(/\/$/, '') || 'http://127.0.0.1:' + server.httpServer.address().port
const { browser, page } = await launch({ width, height })
const result = { browser:browser.version(), viewport: { width, height }, publicRequests: [], preview: [], game: [], errors: [], warnings: [] }
const requests = new Set()
const { ashHeight } = await tsImport('../src/maps/ash/terrain.ts', import.meta.url)
function cameraClearance(x, y, z, node) {
  const clearance = y - ashHeight(x, z)
  assert(clearance >= 1.6 && clearance <= 2.5, node + ' ground camera height: ' + clearance)
  return +clearance.toFixed(3)
}
if (output) await mkdir(output, { recursive: true })
page.setDefaultTimeout(120000)
page.on('pageerror', error => result.errors.push(error.message))
page.on('request', request => requests.add(new URL(request.url()).pathname))
page.on('response', response => {
  if (response.status() >= 400) { result.errors.push(response.status() + ' ' + response.url()); console.error(result.errors.at(-1)) }
})
page.on('console', message => {
  const value = message.text()
  if (message.type() === 'error' || /shader (error|warning)|THREE.WebGLProgram|INVALID_(VALUE|ENUM|OPERATION)/i.test(value)) {
    result.errors.push(value)
    console.error(value)
  } else if (message.type() === 'warning' && !result.warnings.includes(value)) result.warnings.push(value)
})

// Observe the release's normal renderer and world through Three's inspector event.
// The test never replaces render(), draw functions, simulation time or frame scheduling.
await page.addInitScript(() => {
  localStorage.setItem('windtrace.introSeen.v1', '1')
  const events = window.__THREE_DEVTOOLS__ = new EventTarget()
  const scenes = []
  let renderer
  events.addEventListener('observe', ({ detail }) => {
    if (detail.isWebGLRenderer) renderer = detail
    if (detail.isScene) scenes.push(new WeakRef(detail))
  })
  // Capture the submitted default framebuffer while it is still valid, including the
  // formal game's final film pass. Software compositors can clear it before a DOM screenshot.
  window.captureAshFrame = () => new Promise((resolve, reject) => {
    const changed = new Map()
    const restore = () => { for (const [scene, callback] of changed) scene.onAfterRender = callback }
    const timer = setTimeout(() => { restore(); reject(Error('No complete canvas frame')) }, 60000)
    for (const ref of scenes) {
      const scene = ref.deref()
      if (!scene) continue
      const after = scene.onAfterRender
      changed.set(scene, after)
      scene.onAfterRender = function(...args) {
        after.apply(this,args)
        const gl = args[0]
        if (gl.getRenderTarget() !== null) return
        const source = gl.domElement
        const probe = document.createElement('canvas')
        probe.width = 64; probe.height = 36
        const context = probe.getContext('2d')
        context.drawImage(source,0,0,probe.width,probe.height)
        const pixels = context.getImageData(0,0,probe.width,probe.height).data
        let sum=0, squares=0, dark=255, bright=0
        for (let i=0;i<pixels.length;i+=4) {
          const luma = pixels[i]*.213 + pixels[i+1]*.715 + pixels[i+2]*.072
          sum += luma; squares += luma*luma
          dark = Math.min(dark,luma); bright = Math.max(bright,luma)
        }
        const n = probe.width*probe.height
        const deviation = Math.sqrt(Math.max(0,squares/n - (sum/n)**2))
        if (deviation < 6 || bright-dark < 40) return
        restore(); clearTimeout(timer)
        resolve({width:source.width,height:source.height,deviation:+deviation.toFixed(2),
          png:source.toDataURL('image/png').split(',')[1]})
      }
    }
  })
  window.readAshInspection = () => {
    const world = scenes.map(ref => ref.deref()).find(scene => scene?.children.some(child => child.isPerspectiveCamera))
    const traveler = world?.getObjectByName('TravelerDrawPackets')?.parent
    const camera = world?.children.find(child => child.isPerspectiveCamera)
    const position = object => object?.position.toArray()
    return {
      actor: position(traveler), camera: position(camera),
      direction: camera?.getWorldDirection(camera.position.clone()).toArray(),
      calls: renderer?.info.render.calls, triangles: renderer?.info.render.triangles,
      resources: renderer ? { ...renderer.info.memory, programs: renderer.info.programs.length } : null,
    }
  }
})

const snapshot = () => page.evaluate(() => window.__MAP_LAB__.state)
const formalSnapshot = () => page.evaluate(() => window.readAshInspection())
const distance = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2])
const labPoint = ({ position }) => [position.x, position.y, position.z]

async function capture(name) {
  if (!output) return
  const { png, ...plate } = await page.evaluate(() => window.captureAshFrame())
  await writeFile(join(output,name+'.png'), Buffer.from(png,'base64'))
  return plate
}

async function cadence(intervals = 12) {
  return page.evaluate(async count => {
    const timestamps = await new Promise(resolve => {
      const stamps = []
      const observe = t => {
        stamps.push(t)
        if (stamps.length === count + 1) resolve(stamps)
        else requestAnimationFrame(observe)
      }
      requestAnimationFrame(observe)
    })
    const durations = timestamps.slice(1).map((t,i) => t - timestamps[i])
    const sorted = [...durations].sort((a,b) => a-b)
    return {
      intervals: count, meanFps: +(1000 * count / (timestamps.at(-1) - timestamps[0])).toFixed(2),
      p95Ms: +sorted[Math.ceil(.95 * count) - 1].toFixed(2),
    }
  }, intervals)
}

async function verifyGL(selector) {
  const gpu = await page.locator(selector).evaluate(canvas => {
    const gl = canvas.getContext('webgl2'), ext = gl.getExtension('WEBGL_debug_renderer_info')
    return { renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      buffer: [gl.drawingBufferWidth, gl.drawingBufferHeight], error: gl.getError(), lost: gl.isContextLost() }
  })
  assert.equal(gpu.error, 0)
  assert.equal(gpu.lost, false)
  assert.deepEqual(result.errors, [])
  return gpu
}
async function enter(url) {
  const response = await page.goto(base + url, { waitUntil: 'domcontentloaded' })
  assert.equal(response.status(), 200)
}
async function persist() {
  if (output) await writeFile(join(output, 'inspection.json'), JSON.stringify(result, null, 2))
}

try {
  await enter('/')
  await page.locator('[data-action=start]').waitFor({ state:'visible' })
  result.publicRequests = [...requests]
  assert(!result.publicRequests.some(path => /map-lab-assets|map-preview|map-game/.test(path)))
  assert.equal(await page.locator('[data-map],a[href*=__map_lab],a[href*=map-preview],a[href*=map-game]').count(), 0)
  assert(!await page.locator('body').innerText().then(text => text.includes('留影残墟')))
  requests.clear()

  await enter('/map-preview.html?__map_lab=ash')
  await page.waitForFunction(() => window.__MAP_LAB__?.state?.map === 'ash' && window.__MAP_LAB__.state.drawCalls > 0)
  const nodes = (await snapshot()).waypoints
  assert(nodes.length >= 5 && nodes.length <= 6)
  const initialResources = (await formalSnapshot()).resources
  if (output) await page.screenshot({ path: join(output, 'preview-interface.png') })
  for (const node of nodes) {
    const reached = await page.locator('[data-waypoint="' + node.id + '"]').evaluate(button => {
      button.click()
      return window.__MAP_LAB__.state
    })
    assert(distance(labPoint(reached),node.at) < .02, node.id + ' initial spawn offset')
    await page.waitForFunction(id => {
      const s = window.__MAP_LAB__.state
      return s.waypoint === id && s.grounded && s.cameraClear
    }, node.id)
    await cadence(2)
    const timing = await cadence(), s = await snapshot()
    const at = labPoint(s)
    assert(distance(at, node.at) < 1.2 && Math.abs(at[1] - node.at[1]) < .35, node.id + ' footing ' + JSON.stringify(at))
    assert(s.mode === 'walk' && s.cameraClear)
    const plate = await capture('preview-' + node.id)
    await page.keyboard.down('w')
    try {
      await page.waitForFunction(p => {
        const v = window.__MAP_LAB__.state.position
        return Math.hypot(v.x - p[0], v.z - p[2]) >= .65
      }, at)
    } finally { await page.keyboard.up('w') }
    const after = await snapshot()
    assert(s.drawCalls > 0 && s.triangles > 0)
    const sample = { id: node.id, name: node.name, at, plate, camera: s.camera, arm: s.cameraArm,
      clearance: cameraClearance(s.camera.x, s.camera.y, s.camera.z, node.id),
      grounded: s.grounded, calls: s.drawCalls, triangles: s.triangles, timing,
      walked: +distance(at, labPoint(after)).toFixed(2), gpu: await verifyGL('#world') }
    result.preview.push(sample)
    console.log('preview', node.id, sample.calls, sample.triangles, timing)
    await persist()
  }
  assert(![...requests].some(path => /\.(png|jpg|jpe?g|webp|avif|glb|gltf)$/i.test(path)))
  await page.locator('[data-mode=fly]').evaluate(button => button.click())
  await page.waitForFunction(() => window.__MAP_LAB__.state.mode === 'fly')
  await page.locator('[data-map=desert]').evaluate(button => button.click())
  await page.waitForFunction(() => window.__MAP_LAB__.state.map === 'desert')
  await page.locator('[data-map=ash]').evaluate(button => button.click())
  await page.waitForFunction(() => window.__MAP_LAB__.state.map === 'ash')
  await page.locator('[data-mode=walk]').evaluate(button => button.click())
  await cadence(3)
  const rebuiltResources = (await formalSnapshot()).resources
  result.hotSwitch = { initialResources, rebuiltResources }
  assert(rebuiltResources.geometries <= initialResources.geometries + 2 && rebuiltResources.textures <= initialResources.textures + 2 &&
    rebuiltResources.programs <= initialResources.programs + 1,
    'Remount retained allocated resources: ' + JSON.stringify(result.hotSwitch))
  await verifyGL('#world')

  for (const [i, node] of nodes.entries()) {
    requests.clear()
    await enter('/map-game.html?__map_lab=ash' + (i === 0 ? '' : '&waypoint=' + encodeURIComponent(node.id)))
    await page.locator('[data-action=start]').evaluate(button => button.click())
    await page.locator('#hud').waitFor({ state:'visible' })
    await page.waitForFunction(expected => {
      const s = window.readAshInspection()
      return s.actor && Math.hypot(s.actor[0] - expected[0], s.actor[2] - expected[2]) < .4 && s.calls > 0
    }, node.at)
    await cadence(2)
    const timing = await cadence(), s = await formalSnapshot()
    assert(Math.abs(s.actor[1] - node.at[1]) < .4, node.id + ' runtime feet: ' + JSON.stringify(s.actor))
    const aim = [node.look[0]-node.at[0], node.look[1]-node.at[2]]
    const along = (s.direction[0]*aim[0]+s.direction[2]*aim[1]) / (Math.hypot(...aim)*Math.hypot(s.direction[0],s.direction[2]))
    assert(along > .92, 'Runtime camera faces away at ' + node.id + ': ' + along)
    if (!i && output) await page.screenshot({ path:join(output, 'game-interface.png') })
    const plate = await capture('game-' + node.id)
    await page.keyboard.down('w')
    try {
      await page.waitForFunction(before => {
        const at = window.readAshInspection().actor
        return at && Math.hypot(at[0] - before[0], at[2] - before[2]) >= .65
      }, s.actor)
    } finally { await page.keyboard.up('w') }
    const after = await formalSnapshot()
    assert(s.calls > 0 && s.triangles > 0)
    const sample = { id:node.id, name:node.name, ...s, plate, timing, clearance: cameraClearance(...s.camera, node.id),
      walked:+distance(s.actor, after.actor).toFixed(2),
      gpu:await verifyGL('#game') }
    assert(![...requests].some(path => /map-lab-assets\/(?:shrine|snow|desert)-|\.(?:glb|gltf)$/i.test(path)))
    result.game.push(sample)
    console.log('game', node.id, s.calls, s.triangles, timing)
    await persist()
  }
  assert.deepEqual(result.errors, [])
} finally {
  await persist()
  await browser.close()
  if (server) await new Promise(done => server.httpServer.close(done))
}
