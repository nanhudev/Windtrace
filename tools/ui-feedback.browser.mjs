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
  const oldText = /风息剑技|风息武技|无想一闪|大斜斩|秘技|领悟|经验值|Lv\s*\.|\bXP\b/
  async function assertClean() {
    assert.doesNotMatch(await page.locator('body').innerText(), oldText)
    assert.equal(await page.locator('.weapon-hud, .wind-meter, .growth, .insight-hint, .insight-box, .arsenal-panel').count(), 0)
  }
  async function fits(node) {
    const bounds = await node.boundingBox()
    assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0 &&
      bounds.x + bounds.width <= size.width && bounds.y + bounds.height <= size.height)
    return bounds
  }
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
    assert.deepEqual(keys.map(({key}) => key), ['WASD', '鼠标 / V', '左键', 'Q / 右键', 'Shift', '空格', 'H / 4', 'R', 'Esc'])
    await assertClean()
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
    const breath = page.locator('.duel-breath')
    const life = page.getByRole('meter', { name: '生命', exact: true })
    const posture = page.getByRole('meter', { name: '主角架势', exact: true })
    assert.equal(await life.getAttribute('aria-valuenow'), '100')
    assert.equal(await posture.getAttribute('aria-valuenow'), '0')
    assert.match(await breath.innerText(), /^调息 3 \/ 3$/)
    assert.match(await page.locator('[data-waypoint]').textContent(), /^\d+ m$/)
    assert.equal(await page.locator('.battle-hint').isVisible(), false)
    await fits(page.locator('.vital'))
    await assertClean()
    await screenshot('journey')
    console.log(width + 'px: exploration HUD checked')

    await page.evaluate(() => {
      const audit = window.feedbackAudit
      audit.manual = true
      for (let i = 0; i < 20 && !audit.game.physics.grounded; i++) audit.tick(1 / 120)
      audit.game.hp = 56
    })
    const breathing = await page.evaluate(() => {
      for (const type of ['keydown', 'keyup'])
        document.dispatchEvent(new KeyboardEvent(type, { code: 'KeyH', bubbles: true }))
      const { game, tick } = window.feedbackAudit
      tick(1 / 120)
      return { active: game.defense.breathing > 0, grounded: game.physics.grounded, mode: game.mode }
    })
    assert.deepEqual(breathing, { active: true, grounded: true, mode: 'play' })
    await page.waitForFunction(() => document.querySelector('.duel-breath.charging')?.textContent.includes('调息中'))
    await page.evaluate(() => {
      const { game, tick } = window.feedbackAudit
      for (let i = 0; i < 100 && game.defense.breathing > 0; i++) tick(1 / 120)
    })
    await page.waitForFunction(() => document.querySelector('.duel-breath').textContent === '调息 2 / 3')
    assert.ok(Number(await life.getAttribute('aria-valuenow')) > 56)
    console.log(width + 'px: recovery charge and countdown verified')
    await page.evaluate(() => { window.feedbackAudit.manual = false })

    await page.keyboard.press('Escape')
    await action('resume').waitFor()
    assert.equal(await hud.isVisible(), false)
    assert.deepEqual(await page.locator('.stack button').evaluateAll(items => items.map(button => button.dataset.action)),
      ['resume', 'settings', 'title'])
    await fits(page.locator('.box'))
    await assertClean()
    await screenshot('pause')
    console.log(width + 'px: pause menu checked')
    await activate('title')

    if (width === 640) {
      await page.evaluate(() => {
        const key = 'windtrace.save.v1'
        const slot = JSON.parse(localStorage.getItem(key))
        Object.assign(slot.checkpoint, { level: 3, xp: 5, totalXp: 125, pendingUpgrades: 2, techniques: ['stride'] })
        slot.checkpoint.breath.wind = 90
        localStorage.setItem(key, JSON.stringify(slot))
      })
      await activate('continue')
      await page.waitForFunction(() => document.querySelector('.duel-breath').textContent === '调息 2 / 3')
      await assertClean()
      const migrated = await page.evaluate(() => window.feedbackAudit.game.checkpoint())
      assert.equal(migrated.breath.charges, 2)
      assert.ok(!('level' in migrated || 'techniques' in migrated || 'wind' in migrated.breath))
      await page.keyboard.press('Escape')
      await action('resume').waitFor()
      await activate('title')
      console.log(width + 'px: legacy checkpoint migrated with its recovery charges')
    }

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
      for (let i = 0; i < 160 && !game.parries; i++) tick(1 / 120)
      return game.parries > 0 && game.sword.canCounter
    })
    assert.equal(parried, true)
    console.log(width + 'px: trial parry registered')
    const hint = page.locator('.battle-hint.show')
    await hint.waitFor()
    assert.equal(await hint.locator('strong').textContent(), '精准防反')
    const finishReady = await page.evaluate(() => Boolean(window.feedbackAudit.game.finishTarget))
    assert.equal(await hint.locator('span').textContent(), finishReady ? '左键 · 处决' : '左键 · 反击')
    const ring = await fits(hint.locator('.parry-clock'))
    assert.equal(Math.round(ring.width), 28)
    assert.equal(Math.round(ring.height), 28)
    await page.locator('.enemy-meter:not([hidden]) .enemy-posture').first().waitFor()
    await assertClean()
    await screenshot('parry')
    await page.keyboard.press('F3')
    await page.waitForFunction(() => {
      const debug = document.querySelector('#debug')
      const feedback = document.querySelector('.battle-hint')
      return !debug.hidden && feedback.getBoundingClientRect().bottom + 10 <= debug.getBoundingClientRect().top
    })
    await fits(hint)
    await assertClean()
    assert.deepEqual(errors, [])
    console.log(JSON.stringify({ viewport: size, legendRows: new Set(keys.map(key => key.y)).size,
      mattePixels: Math.round(bar), parryRing: Math.round(ring.width), consoleErrors: errors.length }))
  } catch (error) {
    console.error('UI feedback check failed at', width + 'px', error, errors)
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
