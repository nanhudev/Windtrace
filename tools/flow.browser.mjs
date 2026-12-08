import assert from 'node:assert/strict'
import { launch, url } from './browser.mjs'

const { browser, page } = await launch({ width: 960, height: 540 })
const control = (action) => page.locator('[data-action="' + action + '"]')
const tab = (name) => page.locator('[data-tab="' + name + '"]')
const cinematic = page.locator('.cinematic')
const hud = page.locator('#hud')
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
page.on('console', (log) => {
  if (log.type() === 'error' || /shader error|INVALID_(VALUE|OPERATION|ENUM)/i.test(log.text())) errors.push(log.text())
})

const profile = () => page.evaluate(() => JSON.parse(localStorage.getItem('windtrace.save.v1')))
const canvasWidth = () => page.locator('#game').evaluate(canvas => canvas.width)
const prefs = () => page.evaluate(() => JSON.parse(localStorage.getItem('windtrace.preferences.v1')))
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
  await page.getByRole('tab').first().waitFor()
  assert.equal(await page.getByRole('tab').count(), 4)
  await page.keyboard.press('ArrowRight')
  assert.equal(await tab('input').getAttribute('aria-selected'), 'true')
  await page.keyboard.press('ArrowDown')
  assert.equal(await page.evaluate(() => document.activeElement.dataset.key), 'sensitivity')
  await page.locator('[data-key=sensitivity]').press('End')
  assert.equal(await page.locator('[data-key=sensitivity]').inputValue(), '2.2')
  await tab('audio').click()
  await page.locator('[data-key=effectsVolume]').press('Home')
  assert.equal(await prefs(), null)
  await control('preview-combat').click()
  await control('preview-ui').click()
  await tab('video').click()
  await page.locator('[data-key=quality]').press('Home')
  assert.equal(await canvasWidth(), Math.round(960 * .76))
  await page.locator('[data-key=showFps]').check()
  assert.match(await page.locator('#debug').textContent(), /^\d+ FPS$/)
  assert.equal(await prefs(), null)
  await control('cancel-settings').click()
  assert.equal(await canvasWidth(), 960)
  assert.equal(await page.locator('#debug').isVisible(), false)
  await control('settings').click()
  await tab('input').click()
  assert.equal(await page.locator('[data-key=sensitivity]').inputValue(), '1')
  await tab('audio').click()
  await page.locator('[data-key=effectsVolume]').press('Home')
  await tab('video').click()
  await page.locator('[data-key=quality]').press('Home')
  await control('save-settings').click()
  assert.equal((await prefs()).quality, 0)
  assert.equal((await prefs()).effectsVolume, 0)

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
  const duration = (Date.now() - started) / 1000
  assert.ok(duration >= 12 && duration < 22, 'Opening duration ' + duration)
  assert.equal(await page.evaluate(() => localStorage.getItem('windtrace.introSeen.v1')), '1')
  const start = (await profile()).checkpoint
  assert.ok(Math.hypot(start.position[0], start.position[1] - 5) < 0.2)
  await page.keyboard.down('w')
  await page.waitForTimeout(570)
  await page.keyboard.up('w')
  await pause()
  const saved = (await profile()).checkpoint
  assert.ok(Math.hypot(...saved.position.map((n, i) => n - start.position[i])) > 0.65)

  await control('settings').click()
  await tab('input').click()
  await page.locator('[data-key=lookMode]').selectOption('drag')
  await page.locator('[data-key=guardBinding]').selectOption('keyboard')
  assert.equal((await prefs()).lookMode, 'pointerLock')
  await page.keyboard.press('Escape')
  assert.ok(await control('resume').isVisible())
  assert.equal(await page.evaluate(() => !!document.pointerLockElement), false)
  await control('settings').click()
  await tab('input').click()
  assert.equal(await page.locator('[data-key=lookMode]').inputValue(), 'pointerLock')
  await tab('story').click()
  await page.locator('[data-key=enemyBars]').selectOption('hidden')
  await control('replay-opening').click()
  await cinematic.waitFor({ state: 'visible' })
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  assert.ok(await cinematic.isVisible())
  await skip('Space')
  await page.locator('#panel-heading').waitFor({ state: 'visible' })
  assert.equal(await tab('story').getAttribute('aria-selected'), 'true')
  assert.equal(await page.locator('[data-key=enemyBars]').inputValue(), 'hidden')
  assert.equal(await page.locator('.cinematic-matte,.cinematic-caption,.cinematic-progress').count(), 0)
  assert.deepEqual((await profile()).checkpoint, saved)
  await control('cancel-settings').click()
  await control('title').click()
  const enriched = await page.evaluate(() => {
    const key = 'windtrace.save.v1'
    const data = JSON.parse(localStorage.getItem(key))
    const { checkpoint } = data
    Object.assign(checkpoint, {
      level: 3, xp: 25, totalXp: 145, pendingUpgrades: 1, owned: ['wind-slash'], techniques: ['resonance'],
      hp: 68, defeated: [1, 2], parries: 3, tutorialReleased: true,
    })
    checkpoint.foes[0] = checkpoint.foes[1] = 0
    localStorage.setItem(key, JSON.stringify(data))
    return checkpoint
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await control('continue').waitFor({ state: 'visible', timeout: 35000 })
  assert.match(await page.locator('.journey-detail').textContent(), /已清剿 2\/13 · /)
  assert.equal((await prefs()).effectsVolume, 0)
  await control('continue').click()
  await hud.waitFor({ state: 'visible' })
  assert.equal(await cinematic.count(), 0)
  const restored = (await profile()).checkpoint
  assert.equal(restored.seed, saved.seed)
  assert.deepEqual(restored.foes, enriched.foes)
  assert.deepEqual(restored.defeated, [1, 2])
  assert.equal(restored.owned, undefined)
  assert.equal(restored.level, undefined)
  assert.deepEqual([restored.hp, restored.parries], [68, 3])
  await page.getByText('残敌 11', { exact: true }).waitFor()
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
  assert.equal(await canvasWidth(), 960)
  assert.equal((await prefs()).quality, 0)
  assert.equal((await prefs()).effectsVolume, 0)
  await tab('audio').click()
  await control('defaults').click()
  await control('save-settings').click()
  assert.ok(await control('resume').isVisible())
  assert.equal((await prefs()).effectsVolume, 1)
  assert.equal((await prefs()).quality, 1)
  assert.equal((await profile()).checkpoint.defeated.length, 0)
  const glError = await page.locator('#game').evaluate(canvas => canvas.getContext('webgl2').getError())
  assert.equal(glError, 0)

  const field = (await profile()).checkpoint
  await page.evaluate((checkpoint) => {
    const key = 'windtrace.save.v1'
    const slot = JSON.parse(localStorage.getItem(key))
    slot.checkpoint = { ...checkpoint, level: 3, totalXp: 120, xp: 0, pendingUpgrades: 2, techniques: [] }
    localStorage.setItem(key, JSON.stringify(slot))
  }, field)
  await page.reload()
  await control('continue').click()
  const cards = control('learn')
  const hint = page.locator('.insight-hint')
  await cards.first().waitFor({ state: 'visible' })
  assert.equal(await cards.count(), 3)
  await page.keyboard.press('Escape')
  await cards.first().waitFor({ state: 'detached' })
  assert.match(await hint.innerText(), /Tab .*2/)
  await page.keyboard.press('Tab')
  await cards.first().waitFor({ state: 'visible' })
  const first = await cards.first().getAttribute('data-technique')
  await page.keyboard.press('1')
  assert.deepEqual((await profile()).checkpoint.techniques, [first])
  assert.match(await page.locator('.insight-box .caption').innerText(), /1/)
  await page.reload()
  await control('continue').click()
  await cards.first().waitFor({ state: 'visible' })
  assert.equal(await cards.count(), 3)
  const second = await cards.nth(1).getAttribute('data-technique')
  await cards.nth(1).click()
  await cards.first().waitFor({ state: 'detached' })
  await hint.waitFor({ state: 'hidden' })
  assert.deepEqual((await profile()).checkpoint.techniques, [first, second])

  await pause()
  await control('techniques').click()
  assert.equal(await page.locator('.arsenal-panel .learned-deck li').count(), first === second ? 5 : 6)
  await control('dismiss-overlay').click()


  await control('settings').click()
  await tab('story').click()
  await control('clear-save').click()
  await control('confirm-clear').waitFor()
  await page.keyboard.press('Escape')
  assert.ok((await profile()).checkpoint)
  await control('clear-save').click()
  await control('confirm-clear').click()
  assert.equal(await profile(), null)
  await control('cancel-settings').click()
  await control('resume').click()
  await hud.waitFor({ state: 'visible' })
  await pause()
  await control('title').click()
  assert.equal(await profile(), null)
  assert.equal(await control('continue').count(), 0)

  assert.deepEqual(errors, [])
  console.log(JSON.stringify({
    duration, shots: 4, savedPosition: saved.position, restoredPosition: restored.position,
    skipKeys: ['Space', 'Escape'], settingsReturned: true, practiceKeptSave: true,
    cancelRestored: true, tabDefaults: true, f3Avoidance: true, confirmedClear: true,
    queuedChoices: [first, second],

  }))
} finally {
  await browser.close()
}
