import assert from 'node:assert/strict'
import { createServer as createHttpServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { gzipSync } from 'node:zlib'
import { createServer } from 'vite'
import { launch } from './browser.mjs'

const software = process.env.WINDTRACE_SOFTWARE_GPU === '1'
const { browser, page } = await launch(software ? { width: 640, height: 360 } : { width: 960, height: 540 })
const errors = []
page.on('pageerror', error => errors.push(error.message))
page.on('console', log => {
  if (log.type() === 'error' || /shader error|INVALID_(VALUE|OPERATION|ENUM)/i.test(log.text()))
    errors.push(log.text())
})
page.setDefaultTimeout(45000)
const action = id => page.locator('[data-action="' + id + '"]')
const hud = page.locator('#hud')
const root = resolve('dist')
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.wasm': 'application/wasm', '.woff2': 'font/woff2' }
const bodies = new Map()
const http = createHttpServer(async (request, response) => {
  const path = resolve(root, '.' + (new URL(request.url, 'http://localhost').pathname.replace(/\/$/, '/index.html')))
  if (!path.startsWith(root + sep)) { response.writeHead(404).end(); return }
  try {
    if (!bodies.has(path)) {
      const raw = await readFile(path)
      bodies.set(path, extname(path) === '.woff2' ? raw : gzipSync(raw))
    }
    response.writeHead(200, { 'Content-Type': types[extname(path)],
      ...(extname(path) === '.woff2' ? {} : { 'Content-Encoding': 'gzip' }) }).end(bodies.get(path))
  } catch {
    response.writeHead(404).end()
  }
})
const dev = await createServer({
  cacheDir: 'node_modules/.vite-runtime-audit',
  server: { port: 4289, strictPort: true, watch: null },
  plugins: [{
    name: 'windtrace-runtime-audit',
    enforce: 'pre',
    transform(code, id) {
      if (!id.endsWith('/src/main.ts')) return
      return code.replace('  titleView(0)', `  titleView(0)
  const audit = window.runtimeAudit = { game, film, renders: 0, samples: [], autoGuard: false, flash: false, manual: false, step: null }
  const tick = game.tick.bind(game)
  const draw = film.render.bind(film)
  audit.step = dt => {
    const flash = game.enemies.some(e => e.flash)
    if (game.practice && audit.autoGuard && flash && !audit.flash) game.input.guard = 1
    audit.flash = flash
    tick(dt)
  }
  game.tick = dt => { if (!audit.manual) audit.step(dt) }
  film.render = (...args) => {
    draw(...args)
    audit.renders++
    if (game.practice && game.mode === 'play') audit.samples.push([
      performance.now(), film.lastDraws, film.lastTriangles, args[3], game.parries, film.renderer.info.programs.length
    ])
  }`)
    },
  }],
})
await page.addInitScript(low => {
  localStorage.setItem('windtrace.introSeen.v1', '1')
  if (low) localStorage.setItem('windtrace.preferences.v1', JSON.stringify({ quality: 0, resolutionScale: .65 }))
}, software)
const sample = () => page.evaluate(() => {
  const { game, film, renders } = window.runtimeAudit
  return { ...film.renderer.info.memory, renders, time: game.elapsed, blur: film.blur }
})
async function pause() {
  await page.keyboard.press('Escape')
  await action('resume').waitFor({ state: 'visible' })
}
async function stableAfterMenu() {
  await page.waitForTimeout(350)
  const first = await sample()
  await page.waitForTimeout(350)
  const second = await sample()
  assert.deepEqual(second, first, 'Menu should reuse one frame and stop simulation')
  return second
}

try {
  await new Promise(resolve => http.listen(0, '127.0.0.1', resolve))
  await page.goto('http://127.0.0.1:' + http.address().port + '/', { waitUntil: 'domcontentloaded' })
  await action('start').waitFor({ state: 'visible' })
  // Exercise the first click while the title is still independent of WebGL.
  await action('start').click()
  await hud.waitFor({ state: 'visible' })
  const network = await page.evaluate(() => {
    const marks = performance.getEntriesByName('windtrace:wasm-resource', 'mark')
    const entries = [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource'),
      ...marks.map(mark => mark.detail)]
    const files = entries.map(({ name, decodedBodySize, encodedBodySize, transferSize, duration }) => ({
      name: new URL(name).pathname, raw: decodedBodySize, compressed: encodedBodySize, transferred: transferSize,
      ms: duration >= 0 ? Math.round(duration) : null,
    }))
    return { titleMs: Math.round(performance.getEntriesByName('windtrace:title-ready')[0].startTime), files }
  })
  assert.equal(network.files.filter(file => file.name.endsWith('.wasm')).length, 1)
  assert.ok(!network.files.some(file => /\.(?:png|glb)$|map-lab-assets/.test(file.name)))
  const bytes = network.files.reduce((total, file) => total + file.compressed, 0)
  assert.ok(bytes > 0 && bytes < 1_800_000)
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ network, compressedBytes: bytes }))

  await dev.listen()
  await page.goto('http://127.0.0.1:4289/')
  await page.locator('#loading').waitFor({ state: 'hidden' })
  await action('practice').click()
  await hud.waitFor({ state: 'visible' })
  await page.evaluate(manual => {
    window.runtimeAudit.autoGuard = true
    window.runtimeAudit.manual = manual
  }, software)
  if (software) {
    // Validate the five combat transitions on software WebGL independently of its display cadence.
    for (let target = 1; target <= 5; target++) {
      const result = await page.evaluate(goal => {
        const audit = window.runtimeAudit, game = audit.game
        for (let i = 0; i < 120 * 18 && game.mode === 'play' && game.parries < goal; i++)
          audit.step(1 / 120)
        return { parries: game.parries, hp: game.hp, elapsed: game.elapsed, attempts: game.trialAttempts,
          enemy: game.enemies[0]?.state, at: game.enemies[0]?.pos.toArray() }
      }, target)
      assert.ok(result.parries >= target, JSON.stringify(result))
      await page.waitForFunction(goal => window.runtimeAudit.samples.at(-1)?.[4] >= goal, target)
    }
  }
  await page.waitForFunction(() => {
    const { game } = window.runtimeAudit
    return game.parries >= 5 || game.mode === 'lost'
  }, null, { timeout: 120000 }).catch(async error => {
    console.error(await page.evaluate(() => {
      const { game, renders } = window.runtimeAudit
      const enemy = game.enemies[0]
      return { mode: game.mode, elapsed: game.elapsed, hp: game.hp, parries: game.parries,
        attempts: game.trialAttempts, renders, enemy: enemy?.state, enemyPosition: enemy?.pos.toArray() }
    }))
    throw error
  })
  const parries = await page.evaluate(() => {
    const { samples } = window.runtimeAudit
    const intervals = []
    let peakDraw = 0, peakTriangles = 0
    for (let i = 1; i < samples.length; i++) {
      const [time, draws, triangles, mono] = samples[i]
      peakDraw = Math.max(peakDraw, draws)
      peakTriangles = Math.max(peakTriangles, triangles)
      if (mono > .3) intervals.push(time - samples[i - 1][0])
    }
    intervals.sort((a, b) => a - b)
    const gl = document.querySelector('canvas').getContext('webgl2')
    const gpu = gl.getExtension('WEBGL_debug_renderer_info')
    return { lines: samples.length, count: samples.at(-1)?.[4] ?? 0, programs: [samples[0][5], samples.at(-1)[5]],
      averageFps: +(1000 * intervals.length / intervals.reduce((a, b) => a + b, 0)).toFixed(2),
      p95Ms: intervals.length ? +intervals[Math.ceil(intervals.length * .95) - 1].toFixed(2) : null, peakDraw, peakTriangles,
      renderer: gpu && gl.getParameter(gpu.UNMASKED_RENDERER_WEBGL), glError: gl.getError() }
  })
  console.log(JSON.stringify({ parries, software }))
  await page.evaluate(() => { window.runtimeAudit.manual = false })
  assert.equal(parries.glError, 0)
  assert.ok(parries.count >= 5, 'Expected five natural practice parries')

  await pause()
  await action('title').click()
  await action('start').click()
  await hud.waitFor({ state: 'visible' })
  const cycles = []
  for (let i = 0; i < 3; i++) {
    await pause()
    const paused = await stableAfterMenu()
    assert.equal(paused.blur, 1)
    await action('settings').click()
    await page.locator('[data-key=resolutionScale]').press('ArrowRight')
    await stableAfterMenu()
    await action('cancel-settings').click()
    await action('title').click()
    await action('continue').click()
    await hud.waitFor({ state: 'visible' })
    await pause()
    await action('title').click()
    await action('start').click()
    await action('confirm-new').click()
    await hud.waitFor({ state: 'visible' })
    await pause()
    cycles.push(await stableAfterMenu())
    await action('resume').click()
  }
  console.log(JSON.stringify({ cycles, consoleErrors: errors }))
  assert.equal(cycles[2].geometries, cycles[1].geometries)
  assert.equal(cycles[2].textures, cycles[1].textures)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await dev.close()
  await new Promise(resolve => http.close(resolve))
}
