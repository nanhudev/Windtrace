import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build, preview } from 'vite'
import { launch } from './browser.mjs'

const outDir = await mkdtemp(join(tmpdir(), 'windtrace-ui-feedback-'))
const output = process.env.WINDTRACE_UI_FRAMES
let server

async function checkViewport(size, port) {
  const { browser, page } = await launch(size)
  const errors = []
  page.setDefaultTimeout(75000)
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', msg => {
    if (msg.type() === 'error' || /shader error|INVALID_(VALUE|OPERATION|ENUM)/i.test(msg.text())) errors.push(msg.text())
  })
  await page.addInitScript(() => {
    localStorage.setItem('windtrace.preferences.v1', JSON.stringify({
      quality: 0, resolutionScale: .55, shadowQuality: 0, cloudShadows: false, contactAO: false, lookMode: 'drag',
    }))
  })
  const width = size.width
  async function screenshot(name) {
    if (!output) return
    const frame = await page.evaluate(() => {
      const audit = window.feedbackAudit
      if (!audit || !['title', 'play', 'opening'].includes(audit.game.mode)) return null
      audit.paint = true
      return audit.draws
    })
    if (frame !== null) await page.waitForFunction(previous => window.feedbackAudit.draws > previous, frame)
    await page.screenshot({ path: join(output, width + '-' + name + '.jpg'), quality: 90 })
  }
  const action = id => page.locator('[data-action="' + id + '"]')
  const activate = id => action(id).evaluate(button => button.click())
  const hud = page.locator('#hud')
  const loader = page.locator('#loading')
  const opening = page.locator('.cinematic')
  let supplyRuntime
  const runtimeGate = new Promise(resolve => { supplyRuntime = resolve })
  try {
    await page.route('**/assets/main-*.js', async route => {
      await runtimeGate
      await route.continue()
    })
    await page.goto('http://127.0.0.1:' + port, { waitUntil: 'domcontentloaded' })
    await action('settings').waitFor({ state: 'visible' })
    assert.equal(await loader.isVisible(), true)
    assert.equal(await page.locator('#game').getAttribute('aria-busy'), 'true')
    const keys = await page.locator('.keys kbd').evaluateAll(items => items.map(key => ({
      key: key.textContent, y: Math.round(key.getBoundingClientRect().y),
    })))
    assert.equal(new Set(keys.map(key => key.y)).size, width === 640 ? 2 : 1)
    const esc = keys.find(key => key.key === 'Esc')
    assert.ok(keys.filter(key => key.y === esc.y).length >= 4)
    await screenshot('preheat')
    await action('settings').click()
    assert.equal(await loader.isVisible(), true)
    assert.equal(await page.evaluate(() => performance.getEntriesByName('windtrace:first-frame').length), 0)
    supplyRuntime()
    console.log(width + 'px: first interaction queued during preheat')
    await page.locator('.preference-box').waitFor({ state: 'visible' })
    await loader.waitFor({ state: 'hidden' })
    assert.equal(await page.locator('#game').getAttribute('aria-busy'), 'false')
    assert.ok(await page.evaluate(() => performance.getEntriesByName('windtrace:first-frame')[0].startTime >
      performance.getEntriesByName('windtrace:title-ready')[0].startTime))
    console.log(width + 'px: first WebGL frame and deferred settings action verified')
    for (const [index, id] of ['video', 'input', 'audio', 'story'].entries()) {
      if (index) await page.keyboard.press('ArrowRight')
      assert.equal(await page.locator('[data-tab="' + id + '"]').getAttribute('aria-selected'), 'true')
      const panel = await page.locator('.preference-box').boundingBox()
      const save = await action('save-settings').boundingBox()
      assert.ok(save.y + save.height <= panel.y + panel.height)
      await page.waitForFunction(() => {
        const { game, T, titleCam } = window.feedbackAudit
        if (!titleCam.view?.enabled || titleCam.view.offsetX > -innerWidth * .28) return false
        const bounds = new T.Box3().setFromObject(game.hero.root, true)
        const corner = new T.Vector3()
        let left = Infinity
        for (const x of [bounds.min.x, bounds.max.x])
          for (const y of [bounds.min.y, bounds.max.y])
            for (const z of [bounds.min.z, bounds.max.z])
              left = Math.min(left, (corner.set(x,y,z).project(titleCam).x * .5 + .5) * innerWidth)
        return left >= document.querySelector('.preference-box').getBoundingClientRect().right + 8
      })
    }
    await screenshot('settings')
    console.log(width + 'px: four settings tabs checked')
    const autoplay = page.locator('[data-key=autoOpening]')
    if (await autoplay.isChecked()) await autoplay.evaluate(input => input.click())
    await activate('save-settings')
    await page.waitForFunction(() => !window.feedbackAudit.titleCam.view?.enabled)
    await screenshot('title')
    await activate('replay-opening')
    await page.waitForFunction(() => Number(document.querySelector('.cinematic')?.style.getPropertyValue('--letterbox')) >= .99)
    const bar = (await page.locator('.cinematic-matte.top').boundingBox()).height
    assert.ok(bar <= size.height * (width === 640 ? .12 : .18) + 1 && bar > 0)
    await screenshot('opening')
    await page.keyboard.down('Space')
    await opening.waitFor({ state: 'detached' })
    await page.keyboard.up('Space')
    console.log(width + 'px: replay returned to the title')

    await activate('start')
    console.log(width + 'px: journey started')
    await hud.waitFor({ state: 'visible' })
    await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('#hud')).opacity) > .99)
    const breath = await page.locator('.duel-breath').innerText()
    assert.match(breath, /调息/)
    assert.doesNotMatch(breath, /风息|%/)
    const meter = page.getByRole('meter', { name: '风息', exact: true })
    assert.equal(await meter.count(), 1)
    assert.equal(await meter.locator('output').textContent(), '34/100')
    assert.match(await page.locator('[data-waypoint]').textContent(), /^\d+ m$/)
    console.log(width + 'px: opening matte and initial HUD checked')
    await page.keyboard.press('Escape')
    await activate('techniques')
    const panel = page.locator('.arsenal-panel')
    const scroll = panel.locator('.arsenal-scroll')
    assert.deepEqual(await panel.evaluate(node => [...node.querySelectorAll('*')]
      .filter(child => ['auto', 'scroll'].includes(getComputedStyle(child).overflowY))
      .map(child => child.className)), ['arsenal-scroll'])
    assert.equal(await panel.evaluate(node => getComputedStyle(node).overflowY), 'hidden')
    const badges = await panel.locator('kbd').evaluateAll(elements => elements.map(el => {
      const text = document.createRange()
      text.selectNodeContents(el)
      return [el.textContent, getComputedStyle(el).whiteSpace, text.getClientRects().length]
    }))
    assert.ok(badges.every(([, whitespace, lines]) => whitespace === 'nowrap' && lines === 1), JSON.stringify(badges))
    assert.ok(badges.some(([key]) => key === 'F / 1') && badges.some(([key]) => key === 'C / 2'))
    assert.ok((await action('dismiss-overlay').boundingBox()).y + (await action('dismiss-overlay').boundingBox()).height <= size.height)
    if (width === 640 && await scroll.evaluate(node => node.scrollHeight > node.clientHeight)) {
      await page.keyboard.press('End')
      await page.waitForFunction(() => document.querySelector('.arsenal-scroll').scrollTop > 0)
    }
    console.log(width + 'px: arsenal checked')
    await screenshot('arsenal')
    await page.keyboard.press('Escape')
    await activate('resume')

    // Use the actual renderer and WindGauge while setting up a level-three feedback frame.
    await page.evaluate(() => {
      const { game } = window.feedbackAudit
      game.growth.restore(120)
      game.autoInsight = false
      game.wind.gain(100)
    })
    await page.locator('.wind-meter.full').waitFor()
    await page.locator('[data-weapon=release].release-ready').waitFor()
    assert.equal(await meter.locator('.charged').count(), 3)
    await screenshot('full-wind')
    await page.keyboard.press('Tab')
    await page.locator('.insight-card').first().waitFor()
    assert.deepEqual((await page.locator('.insight-card-mark').allTextContents()).sort(), ['刃', '波', '風'])
    await screenshot('insight')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await activate('title')

    await page.evaluate(() => { window.feedbackAudit.manual = true })
    await activate('practice')
    await page.waitForFunction(() => window.feedbackAudit.game.mode === 'play')
    const flashed = await page.evaluate(() => {
      const { game, tick } = window.feedbackAudit
      for (let i = 0; i < 3600 && !game.enemies.some(enemy => enemy.flash); i++) tick(1 / 120)
      return game.enemies.some(enemy => enemy.flash)
    })
    assert.equal(flashed, true)
    await page.keyboard.press('q')
    const parried = await page.evaluate(() => {
      const { game, tick } = window.feedbackAudit
      for (let i = 0; i < 160 && !game.canWindSlash; i++) tick(1 / 120)
      return game.canWindSlash
    })
    assert.equal(parried, true)
    const enhanced = page.locator('[data-weapon=slash].enhanced')
    await enhanced.waitFor()
    assert.equal(await enhanced.locator('.weapon-time').textContent(), '零耗')
    assert.equal(await enhanced.evaluate(node => getComputedStyle(node, '::before').animationName), 'parry-slot-sheen')
    const hint = await page.locator('.battle-hint.show').boundingBox()
    const weapons = await page.locator('.weapon-hud').boundingBox()
    const gap = Math.round(width === 640 ? weapons.y - hint.y - hint.height : weapons.x - hint.x - hint.width)
    assert.ok(gap >= 18, 'Battle message-to-weapon clearance: ' + gap)
    await screenshot('parry')
    assert.deepEqual(errors, [])
    console.log(JSON.stringify({ viewport: size, legendRows: new Set(keys.map(key => key.y)).size,
      mattePixels: Math.round(bar), arsenalScrollers: 1, parryClearance: gap, consoleErrors: errors.length }))
  } catch (error) {
    console.error('UI feedback check failed at', width + 'px', errors)
    await screenshot('error').catch(() => {})
    throw error
  } finally {
    supplyRuntime()
    await browser.close()
  }
}

try {
  if (output) await mkdir(output, { recursive: true })
  await build({
    logLevel: 'error', build: { outDir },
    plugins: [{
      name: 'windtrace-feedback-audit', enforce: 'pre',
      transform(code, id) {
        if (!id.endsWith('/src/main.ts')) return
        return code.replace('  titleView(0)', `  titleView(0)
  const audit = window.feedbackAudit = {
    game, T, titleCam, manual: false, paint: true, draws: 0, state: null, tick: game.tick.bind(game),
  }
  game.tick = dt => { if (!audit.manual) audit.tick(dt) }
  const start = game.start.bind(game)
  game.start = (seed = 2016, ...args) => start(seed, ...args)
  const warm = film.warm.bind(film)
  film.warm = (...args) => audit.draws === 0 ? warm(...args) : Promise.resolve()
  const paint = film.render.bind(film)
  // Keep drawing the measured frames even on software WebGL, without saturating the compositor.
  film.render = (...args) => {
    if (!audit.paint && audit.state === game.flow.state) return
    audit.state = game.flow.state
    audit.paint = false
    paint(...args)
    audit.draws++
  }`)
      },
    }],
  })
  server = await preview({ build: { outDir }, preview: { host: '127.0.0.1', port: 0 } })
  const port = server.httpServer.address().port
  const failures = []
  for (const size of [{ width: 640, height: 600 }, { width: 1440, height: 900 }]) {
    try { await checkViewport(size, port) }
    catch (error) { failures.push(error) }
  }
  if (failures.length) throw new AggregateError(failures, 'Windtrace UI browser checks failed')
} finally {
  if (server) {
    server.httpServer.closeAllConnections()
    await new Promise(resolve => server.httpServer.close(resolve))
  }
  await rm(outDir, { recursive: true, force: true })
}
