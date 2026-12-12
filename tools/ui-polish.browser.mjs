import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createServer } from 'vite'
import { launch } from './browser.mjs'

const output = process.env.WINDTRACE_UI_FRAMES
const port = Number(process.env.WINDTRACE_UI_PORT ?? 4268)
const server = await createServer({
  cacheDir: 'node_modules/.vite-ui-polish-qa',
  server: { port, strictPort: true },
  plugins: [{
    name: 'windtrace-ui-polish-audit',
    enforce: 'pre',
    transform(code, id) {
      if (!id.endsWith('/src/main.ts')) return
      return code.replace(/  titleView\(0\)/, `  titleView(0)
  const audit = window.uiAudit = { game, film, titleCam, T, frames: 0, held: '', stopAt: '', suppressDraw: false }
  const render = film.render.bind(film)
  const tick = game.tick.bind(game)
  film.render = (...args) => { if (!audit.suppressDraw) { audit.frames++; return render(...args) } }
  game.tick = dt => {
    if (audit.held) return
    tick(dt)
    if (audit.stopAt === 'cue' && game.enemies.some(enemy => enemy.flash)) audit.held = 'cue'
    if (audit.stopAt === 'parry' && game.sword.canCounter) audit.held = 'parry'
  }`)
    },
  }],
})
await server.listen()
if (output) await mkdir(output, { recursive: true })

async function auditViewport(size) {
  const { browser, page } = await launch(size)
  page.setDefaultTimeout(35000)
  const action = id => page.locator('[data-action="' + id + '"]')
  const prefix = size.width + 'x' + size.height
  const screenshot = name => output && page.screenshot({ path: join(output, prefix + '-' + name + '.jpg'), quality: 91 })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', log => {
    if (log.type() === 'error' || /shader error|INVALID_(VALUE|OPERATION|ENUM)/i.test(log.text())) errors.push(log.text())
  })
  const setHold = stopAt => page.evaluate(stage => {
    window.uiAudit.stopAt = stage
    window.uiAudit.held = ''
  }, stopAt)
  const pauseAndCheckBlur = async name => {
    const scrim = page.locator('.scrim')
    await scrim.waitFor({ state: 'visible' })
    const filter = await scrim.evaluate(node => getComputedStyle(node).backdropFilter)
    assert.doesNotMatch(filter, /blur\(/)
    assert.match(filter, /saturate\(0\.78\).*brightness\(0\.72\)/)
    assert.equal(await page.evaluate(() => window.uiAudit.film.blur), 1)
    await page.waitForTimeout(340)
    const frame = await page.evaluate(() => window.uiAudit.frames)
    await screenshot(name)
    await page.waitForTimeout(140)
    assert.equal(await page.evaluate(() => window.uiAudit.frames), frame, 'Menu must reuse a still 3D frame')
  }
  async function measureCornerSeams(compareLegacy = false) {
    const selector = '.vital::before, .locale::before'
    await page.evaluate(() => { window.uiAudit.suppressDraw = true })
    const frame = async () => (await page.screenshot()).toString('base64')
    const withMask = await frame()
    const hide = await page.addStyleTag({ content: selector + '{ display:none!important }' })
    const bare = await frame()
    await hide.evaluate(node => node.remove())
    let legacy
    if (compareLegacy) {
      const previous = await page.addStyleTag({
        content: selector + '{background:radial-gradient(ellipse at var(--corner) top,rgba(10,18,15,.32) 0%,rgba(10,18,15,.18) 35%,rgba(10,18,15,.05) 68%,transparent 100%)!important}',
      })
      legacy = await frame()
      await previous.evaluate(node => node.remove())
    }
    const result = await page.evaluate(async ({ bare, withMask, legacy }) => {
      const canvas = document.createElement('canvas')
      const w = canvas.width = innerWidth, h = canvas.height = Math.floor(innerHeight * .12)
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      async function read(encoded) {
        const binary = Uint8Array.from(atob(encoded), c => c.charCodeAt(0))
        const image = await createImageBitmap(new Blob([binary], { type: 'image/png' }))
        ctx.drawImage(image, 0, 0)
        image.close()
        return ctx.getImageData(0, 0, w, h).data
      }
      const source = await read(bare)
      async function jump(frame) {
        const data = await read(frame)
        const width = parseFloat(getComputedStyle(document.querySelector('.vital'), '::before').width)
        const edges = [Math.round(w - width), Math.round(width)]
        let max = 0
        for (const edge of edges) {
          for (let x = edge - 2; x <= edge + 2; x++) {
            let difference = 0
            for (let y = 5; y < h; y++) {
              const p = (y * w + x) * 4
              for (let k = 0; k < 3; k++) difference += (source[p+k] - data[p+k]) - (source[p+k-4] - data[p+k-4])
            }
            max = Math.max(max, Math.abs(difference / ((h-5)*3)))
          }
        }
        return Number(max.toFixed(2))
      }
      return { current: await jump(withMask), legacy: legacy ? await jump(legacy) : undefined }
    }, { bare, withMask, legacy })
    await page.evaluate(() => { window.uiAudit.suppressDraw = false })
    assert.ok(result.current < 0.85, prefix + ' contains a vertical HUD mask seam: ' + JSON.stringify(result))
    if (compareLegacy) assert.ok(result.legacy > result.current + 1, 'Legacy mask must reproduce the band: ' + JSON.stringify(result))
    return result
  }

  try {
    await page.goto('http://127.0.0.1:' + port)
    await action('start').waitFor({ state: 'visible' })
    await screenshot('01-title')
    await action('settings').click()
    const gaps = {}
    const settingsClearance = () => page.evaluate(() => {
      const { game, titleCam, T } = window.uiAudit
      const bounds = new T.Box3().setFromObject(game.hero.root, true)
      const point = new T.Vector3()
      let left = Infinity, right = -Infinity
      for (const x of [bounds.min.x, bounds.max.x])
        for (const y of [bounds.min.y, bounds.max.y])
          for (const z of [bounds.min.z, bounds.max.z]) {
            const px = (point.set(x,y,z).project(titleCam).x * .5 + .5) * innerWidth
            left = Math.min(left, px)
            right = Math.max(right, px)
          }
      const form = document.querySelector('.preference-box').getBoundingClientRect()
      return { gap: Math.round(left - form.right), left: Math.round(left), right: Math.round(right), formRight: Math.round(form.right) }
    })
    for (const [i, tab] of ['video', 'input', 'audio', 'story'].entries()) {
      await page.locator('[data-tab="' + tab + '"]').click()
      await page.waitForTimeout(440)
      const bounds = await settingsClearance()
      assert.ok(bounds.gap >= 8, prefix + ' ' + tab + ' intersects the traveler: ' + JSON.stringify(bounds))
      assert.ok(bounds.right <= size.width, prefix + ' clips the traveler')
      gaps[tab] = bounds.gap
      await screenshot('0' + (i + 2) + '-settings-' + tab)
      if (tab === 'input') {
        await page.locator('.quick-reference summary').click()
        await page.locator('.quick-reference[open] dl').waitFor({ state: 'visible' })
        await screenshot('04a-controls-reference')
        await page.locator('.quick-reference summary').click()
        const fov = page.locator('[data-key=fov]')
        for (const key of ['Home', 'End']) {
          await fov.press(key)
          await page.waitForTimeout(180)
          const preview = await settingsClearance()
          assert.ok(preview.gap >= 8 && preview.right <= size.width,
            prefix + ' FOV ' + key + ' violates the safe area: ' + JSON.stringify(preview))
        }
        await page.locator('[data-key=lookMode]').selectOption('drag')
      }
    }
    if (size.width === 1024) {
      await page.locator('[data-tab=input]').click()
      await page.locator('[data-key=fov]').press('Home')
      for (const viewport of [{ width: 640, height: 430 }, { width: 390, height: 640 }]) {
        await page.setViewportSize(viewport)
        await page.waitForTimeout(230)
        const compact = await settingsClearance()
        assert.ok(compact.gap >= 8 && compact.right <= viewport.width,
          'Compact settings violate the safe area: ' + JSON.stringify({ viewport, ...compact }))
        gaps[viewport.width + 'px'] = compact.gap
      }
      await page.setViewportSize(size)
      await page.locator('[data-key=fov]').press('End')
      await page.locator('[data-tab=story]').click()
    }
    await action('save-settings').click()
    await action('start').click()
    await page.waitForFunction(() => Number(document.querySelector('.cinematic-subtitle-shade')?.style.opacity) > .75)
    await screenshot('06-opening')
    await page.keyboard.down('Space')
    await page.locator('.cinematic').waitFor({ state: 'detached' })
    await page.keyboard.up('Space')
    await page.locator('#hud').waitFor({ state: 'visible' })
    await page.waitForFunction(() => document.querySelector('.zone').hidden && Number(getComputedStyle(document.querySelector('#hud')).opacity) > .95)
    assert.equal(await page.locator('#ui .scrim, .cinematic').count(), 0)
    const playSeam = await measureCornerSeams(true)
    await screenshot('07-exploration')
    await page.keyboard.press('Escape')
    await action('resume').waitFor({ state: 'visible' })
    await pauseAndCheckBlur('08-pause')
    await action('resume').click()
    assert.equal(await page.locator('.scrim').count(), 0)
    await page.keyboard.press('Escape')
    await action('title').click()

    await setHold('cue')
    await action('practice').click()
    await page.waitForFunction(() => window.uiAudit.held === 'cue')
    await page.keyboard.press('q')
    await setHold('parry')
    await page.waitForFunction(() => window.uiAudit.held === 'parry')
    const clock = page.locator('.parry-clock')
    const bounds = await clock.boundingBox()
    assert.ok(bounds && Math.abs(bounds.x + bounds.width / 2 - size.width / 2) < 1)
    assert.ok(bounds.y > size.height / 2 && bounds.y + bounds.height < size.height)
    assert.ok((await page.locator('.battle-copy').boundingBox()).y > bounds.y + bounds.height)
    assert.equal(await page.locator('.weapon-slot:visible').count(),0)
    assert.equal(await page.locator('.vital [role=meter]:visible').count(),2)
    assert.equal(await page.locator('.vital .learned-mark, #hud .wind-seal').count(), 0)
    assert.ok(await page.evaluate(() => window.uiAudit.game.film >= .85))
    const parrySeam = await measureCornerSeams()
    await screenshot('09-precise-parry')
    await setHold('')
    await page.keyboard.press('Escape')
    await action('title').click()

    await action('continue').click()
    // Keep the real enemy attack, death animation and result route while shortening the setup.
    await page.evaluate(() => {
      const g=window.uiAudit.game, foe=g.enemies.find(e=>e.camp===0 && e.hp>0)
      g.hp=6
      g.physics.reset(foe.pos.x,foe.pos.z+2.9)
      foe.wake()
    })
    await page.locator('#ui.mode-lost').waitFor({ state: 'visible' })
    await page.getByRole('heading', { name: '止步于风中' }).waitFor({ state: 'visible' })
    await page.locator('.round-highlight').waitFor({ state: 'visible' })
    await pauseAndCheckBlur('10-defeat')
    await action('retry').click()
    await page.locator('#hud').waitFor({ state: 'visible' })
    assert.equal(await page.locator('.scrim, .cinematic').count(), 0)
    assert.deepEqual(errors, [])
    return { viewport: prefix, gaps, playSeam, parrySeam, parryRing: Math.round(bounds.width), consoleErrors: errors.length }
  } finally {
    await browser.close()
  }
}

try {
  const reports = []
  for (const size of [{ width: 1280, height: 720 }, { width: 1024, height: 1024 }])
    reports.push(await auditViewport(size))
  if (output) await writeFile(join(output, 'validation.json'), JSON.stringify(reports, null, 2) + '\n')
  console.log(JSON.stringify(reports))
} finally {
  await server.close()
}
