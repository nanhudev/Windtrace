import assert from 'node:assert/strict'
import { launch, url } from './browser.mjs'

const { browser, page } = await launch({ width: 960, height: 540 })
const control = (action) => page.locator('[data-action="' + action + '"]')
const tab = (name) => page.locator('[data-tab="' + name + '"]')
const cinematic = page.locator('.cinematic')
const hud = page.locator('#hud')
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
page.on('console', (log) => { if (log.type() === 'error') errors.push(log.text()) })

const profile = () => page.evaluate(() => JSON.parse(localStorage.getItem('windtrace.journey.v1')))
const prefs = () => page.evaluate(() => JSON.parse(localStorage.getItem('windtrace.preferences.v1')))
const slider = key => page.locator('[data-key="' + key + '"]')
async function pause() {
  await page.keyboard.press('Escape')
  await control('resume').waitFor({ state: 'visible' })
}

async function skip(key) {
  await page.keyboard.down(key)
  try {
    await cinematic.waitFor({ state: 'detached', timeout: 8000 })
  } finally {
    await page.keyboard.up(key)
  }
}

try {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.locator('#loading').waitFor({ state: 'hidden', timeout: 35000 })
  assert.equal(await control('continue').count(), 0)
  await control('settings').click()
  assert.equal(await page.getByRole('tab').count(), 4)
  assert.equal((await control('save-settings').innerText()).replace(/\s+/g, ' '), '← 保存并返回')
  await page.keyboard.press('ArrowRight')
  assert.equal(await tab('input').getAttribute('aria-selected'), 'true')
  await page.keyboard.press('ArrowDown')
  assert.equal(await page.evaluate(() => document.activeElement.dataset.key), 'sensitivity')
  await slider('sensitivity').press('End')
  assert.equal(await slider('sensitivity').inputValue(), '2.2')
  await page.keyboard.press('Escape')
  await control('settings').click()
  await tab('input').click()
  assert.equal(await slider('sensitivity').inputValue(), '1')
  await slider('pointerMode').selectOption('drag')
  await tab('audio').click()
  assert.equal(await page.locator('#settings-content input[type=range]').count(), 4)
  await slider('effectsVolume').press('Home')
  await tab('video').click()
  await slider('quality').press('Home')
  assert.equal(await prefs(), null)
  await control('save-settings').click()
  assert.equal((await prefs()).effectsVolume, 0)
  assert.equal((await prefs()).quality, 0)
  assert.equal((await prefs()).pointerMode, 'drag')

  await control('start').click()
  await cinematic.waitFor({ state: 'visible' })
  await page.keyboard.press('Space')
  await page.keyboard.press('KeyW')
  assert.equal(await hud.isVisible(), false)
  assert.equal(await profile(), null)
  const started = Date.now()
  for (const shot of [1, 2, 3, 4])
    await page.locator('.cinematic[data-shot="' + shot + '"] .cinematic-caption')
      .waitFor({ state: 'visible', timeout: 15000 })
  await cinematic.waitFor({ state: 'detached', timeout: 12000 })
  await hud.waitFor({ state: 'visible' })
  await page.locator('[data-waypoint]').waitFor({ state: 'visible' })
  assert.match(await page.locator('[data-waypoint]').innerText(), /^前往残塔 .+ m$/)
  await page.keyboard.press('F3')
  await page.locator('#debug').waitFor({ state: 'visible' })
  await page.waitForFunction(() => {
    const hint = document.querySelector('.battle-hint').getBoundingClientRect()
    const debug = document.querySelector('#debug').getBoundingClientRect()
    return hint.height > 0 && hint.bottom < debug.top
  })
  await page.keyboard.press('F3')
  await page.locator('#debug').waitFor({ state: 'hidden' })
  const duration = (Date.now() - started) / 1000
  assert.ok(duration >= 12 && duration < 22, 'Opening duration ' + duration)
  assert.equal(await page.evaluate(() => localStorage.getItem('windtrace.opening.seen.v1')), '1')
  const start = (await profile()).checkpoint
  assert.ok(Math.hypot(start.position[0], start.position[1] - 5) < 0.2)
  await page.keyboard.down('w')
  await page.waitForTimeout(570)
  await page.keyboard.up('w')
  await pause()
  const saved = (await profile()).checkpoint
  assert.ok(Math.hypot(...saved.position.map((n, i) => n - start.position[i])) > 0.65)

  await control('settings').click()
  await tab('story').click()
  await slider('autoSheath').press('Home')
  await control('replay-opening').click()
  await cinematic.waitFor({ state: 'visible' })
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  assert.ok(await cinematic.isVisible())
  await skip('Space')
  await page.locator('#panel-heading').waitFor({ state: 'visible' })
  assert.equal(await tab('story').getAttribute('aria-selected'), 'true')
  assert.equal(await slider('autoSheath').inputValue(), '0')
  assert.deepEqual((await profile()).checkpoint, saved)
  await control('cancel-settings').click()
  await control('title').click()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await control('continue').waitFor({ state: 'visible', timeout: 35000 })
  assert.equal((await prefs()).effectsVolume, 0)
  await control('continue').click()
  await hud.waitFor({ state: 'visible' })
  assert.equal(await cinematic.count(), 0)
  const restored = (await profile()).checkpoint
  assert.equal(restored.seed, saved.seed)
  assert.deepEqual(restored.foes, saved.foes)
  assert.ok(Math.hypot(...restored.position.map((n, i) => n - saved.position[i])) < 1.25)

  await pause()
  await control('title').click()
  const beforePractice = (await profile()).checkpoint
  await control('replay-opening').click()
  await cinematic.waitFor({ state: 'visible' })
  await skip('Escape')
  await control('continue').waitFor({ state: 'visible' })
  await control('practice').click()
  await hud.waitFor({ state: 'visible' })
  assert.equal(await cinematic.count(), 0)
  await pause()
  await control('title').click()
  assert.deepEqual((await profile()).checkpoint, beforePractice)

  await control('start').click()
  await control('confirm-new').waitFor({ state: 'visible' })
  await control('back').click()
  assert.deepEqual((await profile()).checkpoint, beforePractice)
  await control('start').click()
  await control('confirm-new').click()
  await hud.waitFor({ state: 'visible' })
  assert.equal(await cinematic.count(), 0)
  await pause()
  await control('settings').click()
  await control('defaults').click()
  assert.equal(await slider('quality').inputValue(), '1')
  assert.equal((await prefs()).quality, 0)
  await control('save-settings').click()
  assert.equal((await prefs()).effectsVolume, 0)
  assert.equal((await prefs()).quality, 1)
  assert.equal((await prefs()).autoSheath, 7)

  const beforeClear = (await profile()).checkpoint
  await control('settings').click()
  await tab('story').click()
  await control('clear-save').click()
  await control('confirm-clear').waitFor({ state: 'visible' })
  await page.keyboard.press('Escape')
  assert.deepEqual((await profile()).checkpoint, beforeClear)
  await control('clear-save').click()
  await control('confirm-clear').click()
  assert.equal((await profile()).checkpoint, null)
  await control('save-settings').click()
  await control('resume').click()
  await page.waitForTimeout(300)
  await pause()
  await control('title').click()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await control('start').waitFor({ state: 'visible', timeout: 35000 })
  assert.equal(await control('continue').count(), 0)

  assert.deepEqual(errors, [])
  console.log(JSON.stringify({
    duration, shots: 4, savedPosition: saved.position, restoredPosition: restored.position,
    skipKeys: ['Space', 'Escape'], settingsReturned: true, practiceKeptSave: true,
    cancelRestored: true, tabDefaults: true, f3Avoidance: true, confirmedClear: true,
  }))
} finally {
  await browser.close()
}
