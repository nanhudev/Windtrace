import { strict as assert } from 'node:assert'
import { join, extname } from 'node:path'
import { mkdir, readFile } from 'node:fs/promises'
import { launch } from './browser.mjs'

const dimensions = process.env.WINDTRACE_VIEWPORT?.split('x').map(Number)
const { browser, page } = await launch(dimensions?.length === 2 ? { width: dimensions[0], height: dimensions[1] } : undefined)
const fixture = !process.env.WINDTRACE_URL
const base = (process.env.WINDTRACE_URL || 'https://windtrace-preview.test').replace(/\/$/, '')
const output = process.env.WINDTRACE_MAP_FRAMES
const errors = [], requests = new Set(), results = []
const budgets = { shrine: 95, desert: 85, snow: 95 }
const targetFPS = Number(process.env.WINDTRACE_MIN_FPS ?? 0)
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript',
  '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.png': 'image/png', '.woff2': 'font/woff2' }

if (fixture) {
  // Verify the exact packaged files in a real browser without depending on a listener or a proxy.
  await page.route(base + '/**', async (route) => {
    const file = new URL(route.request().url()).pathname.slice(1) || 'index.html'
    const body = await readFile(join('dist', file)).catch(() => null)
    if (!body) return route.fulfill({ status: 404, body: 'Missing build output' })
    await route.fulfill({ body, contentType: mime[extname(file)] ?? 'application/octet-stream' })
  })
}
if (output) await mkdir(output, { recursive: true })
page.on('request', request => requests.add(request.url()))
page.on('pageerror', error => errors.push(error.message))
page.on('console', message => {
  if (message.type() === 'error' || /shader (error|warning)|THREE.WebGLProgram|INVALID_(?:OPERATION|VALUE)|WebGL.*error/i.test(message.text())) errors.push(message.text())
})
const state = () => page.evaluate(() => window.__MAP_LAB__.state)
const waitState = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 90000 })
async function capture(frame) {
  if (output) await page.screenshot({ path: join(output, frame + '.png'), timeout: 60000 })
}
async function go(at) {
  assert(await page.evaluate(p => window.__MAP_LAB__.teleport(p), at), 'Invalid teleport ' + JSON.stringify(at))
  await elapsed(.28)
}
async function elapsed(seconds) {
  const end = (await state()).time + seconds
  await waitState(end => window.__MAP_LAB__.state.time >= end, end)
}
async function hold(key, time) {
  await page.keyboard.down(key)
  try { await elapsed(time) } finally { await page.keyboard.up(key) }
}
async function enter(map) {
  console.log('Inspecting', map)
  await page.goto(base + '/?__map_lab=' + map, { waitUntil: 'commit' })
  await waitState(id => window.__MAP_LAB__?.state?.map === id && window.__MAP_LAB__.state.drawCalls > 0, map)
  assert.equal(new URL(page.url()).searchParams.get('__map_lab'), map)
}
const speed = s => Math.hypot(s.velocity.x, s.velocity.z)
const moved = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)

try {
  console.log('Checking public entry isolation')
  await page.goto(base + '/')
  await page.locator('#loading').waitFor({ state: 'hidden', timeout: 45000 })
  assert.equal(await page.evaluate(() => typeof window.__MAP_LAB__), 'undefined')
  assert.equal(await page.locator('[data-map], [href*="map-preview"]').count(), 0)
  assert(![...requests].some(path => /map-lab-assets|map-preview/.test(path)))
  assert.equal(errors.length, 0, errors.join('\n'))

  await page.goto(base + '/?__map_lab=unknown')
  await page.locator('#loading').waitFor({ state: 'hidden', timeout: 45000 })
  assert.equal(await page.evaluate(() => typeof window.__MAP_LAB__), 'undefined')
  requests.clear()
  const preview = await page.goto(base + '/map-preview.html')
  assert.equal(preview.status(), 200)
  assert.equal(await page.evaluate(() => typeof window.__MAP_LAB__), 'undefined')
  assert.equal(await page.locator('#inspection').isVisible(), false)

  await enter('shrine')
  assert.equal(errors.length, 0, errors.join('\n'))
  assert(![...requests].some(path => /map-lab-assets\/(desert|snow)-/.test(path)), 'Other maps were requested before switching')
  const lit = (await state()).activity.lit
  await page.keyboard.press('f')
  await waitState(count => window.__MAP_LAB__.state.activity.lit > count, lit)
  await capture('shrine-lantern-lit')
  await go('forest')
  const leaves = (await state()).activity.disturbed
  await page.keyboard.press('f')
  await waitState(count => window.__MAP_LAB__.state.activity.disturbed > count, leaves)
  await go({ x: 29.8, z: 16.5, look: [34, 18] })
  const spray = (await state()).activity.splashes
  await hold('w', .88)
  assert((await state()).activity.splashes > spray, 'Walking through the brook should create ripples and splashes')
  await go('brook')
  const crossing=(await state()).position
  await hold('w',3.48)
  const across=(await state()).position
  assert(moved(crossing,across)>8 && across.z<15.5,'Crossing the shrine bridge stalled at '+JSON.stringify(across))
  await go({ x: 0, z: -67.8, look: [0, -77] })
  await page.keyboard.press('f')
  await waitState(() => window.__MAP_LAB__.state.activity.name.includes('铜铃'))
  await visit('shrine')

  await enter('desert')
  await go('ridge')
  await page.keyboard.down('w')
  try {
    await waitState(() => window.__MAP_LAB__.state.traversal.sliding && Math.hypot(
      window.__MAP_LAB__.state.velocity.x, window.__MAP_LAB__.state.velocity.z) > 7.0)
  } finally { await page.keyboard.up('w') }
  const slide = await state()
  assert(slide.activity.prints > 2, 'Surfing must stamp a trail')
  await capture('desert-slide-track')
  await go('vortex')
  assert((await state()).traversal.quicksand, 'The quicksand waypoint should start inside the trap')
  const before = await state()
  await elapsed(.66)
  assert(moved(before.position, (await state()).position) > .08, 'Quicksand should pull the stationary player')
  await page.locator('#world').focus()
  await page.keyboard.press('Space')
  await waitState(y => window.__MAP_LAB__.state.position.y > y + .56 && !window.__MAP_LAB__.state.traversal.quicksand, before.position.y)
  await go({x:20.3,z:35.5,look:[19,22]})
  const beforeBanner = (await state()).activity.disturbed
  await go({x:19.2,z:31.7,look:[19.2,29.2]})
  await page.keyboard.press('f')
  await waitState(count=>window.__MAP_LAB__.state.activity.disturbed > count,beforeBanner)
  await visit('desert')

  await enter('snow')
  const pine = (await state()).activity.disturbed
  await page.keyboard.press('f')
  await waitState(count => window.__MAP_LAB__.state.activity.disturbed > count, pine)
  const prints = (await state()).activity.prints
  await hold('w', 1.3)
  assert((await state()).activity.prints > prints + 3, 'Walking must leave a snow trail')
  await capture('snow-track')
  await go('walkway')
  const walkway = (await state()).position
  await hold('w', 1.05)
  const deck = await state()
  assert(deck.grounded && moved(walkway, deck.position) > 2.5 && deck.position.y > walkway.y + .45, 'Cliff walkway should be traversable')
  await go('wind')
  await waitState(() => window.__MAP_LAB__.state.traversal.wind > .44 && !window.__MAP_LAB__.state.traversal.sheltered &&
    Math.abs(window.__MAP_LAB__.state.traversal.pushX) > 3.5)
  const exposed = await state()
  const snowFires = exposed.activity.lit
  await go('shelter')
  const sheltered = await state()
  assert(sheltered.traversal.sheltered, 'Wind shadow should register behind a boulder')
  assert(Math.abs(sheltered.traversal.pushX) < Math.abs(exposed.traversal.pushX) * .4, 'Cover should reduce physical wind force')
  assert(sheltered.activity.lit > snowFires, 'Approaching the shelter should light its brazier')
  await capture('snow-brazier-lit')
  await visit('snow')

  await page.locator('[data-mode=fly]').click()
  const fly = await state()
  await hold('e', .41)
  assert((await state()).camera.y > fly.camera.y + 3, 'Free camera should ascend independently')
  assert.equal((await state()).position.y, fly.position.y)
  await page.locator('[data-map=shrine]').click()
  await waitState(() => window.__MAP_LAB__.state.map === 'shrine' && window.__MAP_LAB__.state.mode === 'fly')
  await page.locator('[data-mode=walk]').click()
  await waitState(() => window.__MAP_LAB__.state.mode === 'walk')
  // Measured waypoint FPS above uses the native frame clock on all three maps.
  // Install the clock in a fresh document only for this final key sequence.
  await page.clock.install()
  await enter('snow')
  await go({ x: -11, y: 59.9, z: -55.0, look: [-11, -70] })
  await page.locator('#world').focus()
  // Only the narrow bridge run needs deterministic input timing. CDP round trips
  // on a busy renderer can otherwise consume the entire approach before Space.
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 1000))
  try {
    await page.keyboard.down('Shift')
    await page.keyboard.down('w')
    await page.clock.runFor(190)
    await page.keyboard.press('Space')
    await page.clock.runFor(32)
    const launch = await state()
    assert(launch.velocity.y > 0, 'Jump key should launch the traveler from the near deck')
    await page.clock.runFor(658)
    const landing = await state()
    assert(landing.position.z < -59.5 && landing.position.y > 59.0, 'Jump should cross the broken section')
  } finally {
    await page.keyboard.up('w')
    await page.keyboard.up('Shift')
    await page.clock.resume()
  }
  await waitState(() => {
    const s = window.__MAP_LAB__.state
    return s.grounded && s.position.z < -59.5 && s.position.y > 59.0
  })
  assert.equal(errors.length, 0, errors.join('\n'))
  assert(![...requests].some(url => /\.(?:gl[bt]f?|gltf|png|jpe?g|webp|avif)(?:$|[?#])/i.test(url)), 'A preview requested a model or raster image')
  console.log('Traversal verified', { sandSpeed: speed(slide), exposed: exposed.traversal.pushX, sheltered: sheltered.traversal.pushX })
  console.table(results)
} finally {
  await browser.close()
}

async function visit(map) {
  const initial = await state()
  assert(initial.waypoints.length >= 5)
  if (map === 'snow') assert(initial.size >= 320)
  assert(await page.evaluate(() => Object.isFrozen(window.__MAP_LAB__.state) &&
    Object.isFrozen(window.__MAP_LAB__.state.waypoints[0].at)))
  assert.equal(await page.locator('#world').evaluate((canvas) => {
    const gl = canvas.getContext('webgl2')
    return gl && !gl.isContextLost() ? gl.getError() : -1
  }), 0)
  for (const w of initial.waypoints) {
    const start=(await state()).time
    await page.locator('[data-waypoint=' + w.id + ']').click()
    await waitState(({ id, since }) => {
      const sample=window.__MAP_LAB__.state
      return sample.waypoint===id && sample.time>since && sample.grounded && sample.cameraClear
    },{ id:w.id, since:start+(targetFPS ? .72 : .01) })
    const s = await state()
    assert(s.grounded, map + '/' + w.id + ' should land on solid ground')
    const label=map+'/'+w.id
    assert(s.drawCalls>0 && s.drawCalls<=budgets[map],label+' draw calls: '+s.drawCalls)
    if(map==='shrine')assert(s.triangles<=320000,label+' triangles: '+s.triangles)
    assert(s.cameraClear && s.cameraArm>=2.6,label+' camera arm: '+s.cameraArm)
    if(targetFPS)assert(s.fps>=targetFPS,label+' FPS: '+s.fps)
    results.push({map,waypoint:w.id,fps:s.fps,calls:s.drawCalls,triangles:s.triangles,arm:+s.cameraArm.toFixed(2)})
    assert.equal(errors.length,0,errors.join('\n'))
    console.log(label, s.drawCalls + ' DRAW', s.triangles + ' TRI')
    await capture(map+'-'+w.id)
  }
}

