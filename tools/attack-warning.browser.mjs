import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { launch, url } from './browser.mjs'
import { sampleCombatPerformance, verifyDuel } from './duel.browser.mjs'

const session = await launch()
const browser = session.browser
let page = session.page
const errors = []
function observePage() {
  page.setDefaultTimeout(40_000)
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() !== 'error' && !/INVALID_(VALUE|OPERATION|ENUM)|shader error/i.test(message.text())) return
    errors.push(message.text())
    console.error(message.text())
  })
}
async function freshPage() {
  // Navigation can leave the previous WebGL context and all its render targets
  // pending GC. Close it explicitly before booting the next independent world.
  await page.close()
  page = await browser.newPage({viewport: {width:480, height:270}})
  observePage()
  await page.addInitScript(() => localStorage.setItem('windtrace.preferences.v1', JSON.stringify({
    quality: 0, resolutionScale: .76, autoResolution: false, lookMode: 'drag', muted: true,
  })))
}
observePage()
const saveFrame = (stage, data) => {
  const name = 'attack-warning-' + stage
  return writeFile('QA/' + name + '.png', Buffer.from(data.split(',')[1], 'base64'))
}

async function capture(stage) {
  const withCue = await page.evaluate(() => window.warningCheck.frame)
  await saveFrame(stage, withCue)
  const { point, withoutCue } = await page.evaluate(() => ({
    point: window.warningCheck.point,
    withoutCue: window.warningCheck.hiddenFrame,
  }))
  const changed = await page.evaluate(async ({ withCue, withoutCue, point }) => {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    async function pixels(data) {
      const bytes = Uint8Array.from(atob(data.split(',')[1]), (c) => c.charCodeAt(0))
      const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
      canvas.width = image.width
      canvas.height = image.height
      ctx.drawImage(image, 0, 0)
      image.close()
      return point
        ? ctx.getImageData(Math.round(point.x) - 40, Math.round(point.y) - 40, 80, 80).data
        : ctx.getImageData(0, 0, canvas.width, canvas.height).data
    }
    const shown = await pixels(withCue)
    const hidden = await pixels(withoutCue)
    let count = 0
    for (let i = 0; i < shown.length; i += 4) {
      const difference = Math.abs(shown[i] - hidden[i]) +
        Math.abs(shown[i + 1] - hidden[i + 1]) + Math.abs(shown[i + 2] - hidden[i + 2])
      if (difference >= 35) count++
    }
    return count
  }, { withCue, withoutCue, point })
  // A blade-edge reflection spans only a few pixels at this distance.
  assert.ok(changed >= 6, stage + ' must read in the rendered image: ' + changed)
  console.log(stage + ' visible in ' + changed + ' contrasting pixels')
  return changed
}

async function verifyTrial() {
  await page.goto(url + '/?qa=traveler', { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => !!window.travelerReview)
  const practice = page.getByRole('button', { name: /防反试炼/ })
  await practice.click()
  // Advance the real combat clock until each cue; slow software GL must not
  // consume the white flash or the guard window while Chrome saves the image.
  await page.evaluate(async () => {
    const { g, step, render, film } = window.travelerReview
    const { Sound } = await import('/src/game/audio.ts')
    const { contactTime, cueLead } = await import('/src/game/enemy-attacks.ts')
    const check = window.warningCheck = { anchorError: {}, cues: 0 }
    const cue = Sound.prototype.cue
    Sound.prototype.cue = function (...args) { check.cues++; return cue.apply(this, args) }
    let args
    const draw = film.render.bind(film)
    film.render = (...call) => { args = call; draw(...call) }
    check.until = (test, limit = 1200) => {
      for (let i = 0; i < limit && !test(); i++) step(1)
      if (!test()) throw Error('Combat cue was not reached within ' + limit + ' fixed steps')
    }
    check.capture = (stage, marker) => {
      render()
      check.frame = film.canvas.toDataURL('image/png')
      if (!marker) return
      const tip = g.trialEnemy.rig.tip
      check.anchorError[stage] = marker.position.distanceTo(tip)
      const point = marker.position.clone().project(args[1])
      check.point = { x: (1+point.x)*film.canvas.width/2, y: (1-point.y)*film.canvas.height/2 }
      marker.visible = false
      try {
        draw(...args)
        check.hiddenFrame = film.canvas.toDataURL('image/png')
      } finally { marker.visible = true }
    }
    const enemy = g.trialEnemy
    check.until(() => g.effects.signals.marker(enemy.id) && enemy.secondsToCue > 0)
    check.chargeAt = g.elapsed
    check.expectedLead = Math.min(.41, contactTime(enemy.beat) - cueLead)
    step(9)
    check.capture('charge', g.effects.signals.marker(enemy.id))
  })
  const chargePixels = await capture('charge')
  await page.evaluate(() => {
    const { g } = window.travelerReview, check = window.warningCheck, enemy = g.trialEnemy
    check.until(() => enemy.flash)
    const marker = g.effects.signals.marker(enemy.id)
    check.flashAt = g.elapsed
    check.flashColor = marker.material.uniforms.tint.value.getHexString()
    check.cuesAtFlash = check.cues
    check.capture('flash', marker)
  })
  const flashPixels = await capture('flash')
  await page.keyboard.press('q')
  await page.evaluate(() => {
    const { g } = window.travelerReview, check = window.warningCheck, enemy = g.trialEnemy
    check.until(() => g.sword.guardLeft > 0, 40)
    check.guardAt = g.elapsed
    check.until(() => g.parries > 0, 50)
    Object.assign(check, { parryAt:g.elapsed, parryFilm:g.film, window:g.sword.window,
      hp:g.hp, cueDismissed:!g.effects.signals.marker(enemy.id) })
    // Enable a lethal physical counter in the otherwise immortal trial.
    enemy.hp = 10
    g.trialEnemy = null
    check.capture('parry')
  })
  await page.getByText('精准防反', { exact: true }).waitFor()
  await page.locator('.battle-hint .parry-clock:visible').waitFor()
  await saveFrame('parry', await page.evaluate(() => window.warningCheck.frame))
  const details = await page.evaluate(() => {
    const { chargeAt, expectedLead, flashAt, guardAt, parryAt, parryFilm, window: guardWindow, hp, cueDismissed, anchorError, flashColor, cuesAtFlash } = window.warningCheck
    return { chargeAt, expectedLead, flashAt, guardAt, parryAt, parryFilm, guardWindow, hp, cueDismissed, anchorError, flashColor, cuesAtFlash }
  })
  const leadMs = Math.round((details.flashAt - details.chargeAt) * 1000)
  assert.ok(leadMs > 0 && Math.abs(leadMs - 1000 * details.expectedLead) <= 10,
    'Windup glint must be present from the available anticipation: ' + JSON.stringify({ leadMs, expected:details.expectedLead }))
  assert.equal(details.anchorError.charge, 0, 'Windup glint moved off the weapon tip')
  assert.equal(details.anchorError.flash, 0, 'Bright glint moved off the weapon tip')
  const flashToParryMs = Math.round((details.parryAt - details.flashAt) * 1000)
  const activeGuardToParryMs = Math.round((details.parryAt - details.guardAt) * 1000)
  assert.equal(details.guardWindow, 0.21)
  assert.equal(details.flashColor, 'e5e9ef')
  assert.equal(details.cuesAtFlash, 1)
  assert.ok(flashToParryMs >= 220 && flashToParryMs <= 250, 'Unexpected flash-to-contact time: ' + flashToParryMs)
  assert.ok(activeGuardToParryMs > 150 && activeGuardToParryMs < 210, 'Unexpected timing inside the active parry interval: ' + activeGuardToParryMs)
  assert.ok(details.parryFilm > 0.8, 'The first parry frame must already carry the monochrome grade')
  assert.equal(details.hp, 100)
  assert.equal(details.cueDismissed, true)
  console.log(JSON.stringify({
    leadMs, flashToParryMs, activeGuardToParryMs, guardWindowMs: details.guardWindow * 1000,
    chargePixels, flashPixels, hp: details.hp, cueDismissed: details.cueDismissed,
    anchorError: details.anchorError,
  }))

  await page.locator('.battle-hint').getByText(/左键/).waitFor()
  await page.locator('#game').click()
  const execution = await page.evaluate(() => {
    const { g } = window.travelerReview, check = window.warningCheck
    check.until(() => g.events.some(event => event.name === 'riposte-hit'), 100)
    check.capture('riposte')
    return { stage:g.sword.stage, enemyHp:g.enemies[0].hp, hits:g.hits }
  })
  await saveFrame('riposte', await page.evaluate(() => window.warningCheck.frame))
  assert.deepEqual(execution, { stage: 3, enemyHp: 0, hits: 1 })

}

try {
  const failures = []
  try {
    await verifyTrial()
  } catch (error) {
    console.error(error)
    failures.push(error)
  }
  try {
    await sampleCombatPerformance(page)
  } catch (error) {
    console.error(error)
    failures.push(error)
  }
  await freshPage()
  await page.goto(url+'/?qa=traveler', {waitUntil:'domcontentloaded'})
  await page.waitForFunction(() => !!window.travelerReview)
  const failedChecks = []
  for (const [mode, receipt, path, entry] of [
    ['mechanics', 'V03-combat', 'fixtures', 'mechanics'],
    ['systems', 'V03-systems', 'field-fixtures', 'fieldChecks'],
  ]) {
    const [response] = await Promise.all([
      page.waitForResponse(reply => reply.url().endsWith('/__windtrace_capture?name='+receipt+'.json'), { timeout: 90_000 }),
      page.evaluate(async ({path,entry}) => {
        const suite = await import('/src/game/'+path+'.ts')
        await suite[entry](window.travelerReview.g)
      }, {path,entry}),
    ])
    const report = response.request().postDataJSON()
    const failed = report.cases.filter((c) => !c.pass)
    failedChecks.push(...failed)
    if (failed.length) console.error(JSON.stringify(failed))
    console.log('Browser ' + mode + ' checks passed: ' + report.passed + '/' + report.total)
    for (const { name, pass, detail } of report.cases.filter((item) => /扣合|收刀|白闪首拍|极限闪避|夹击|同帧按下/.test(item.name))) {
      const { events, ...measurements } = detail
      console.log(JSON.stringify({ name, pass, ...measurements }))
    }
  }

  await freshPage()
  try {
    await verifyDuel(page, url)
  } catch (error) {
    console.error(error)
    failures.push(error)
  }
  await freshPage()
  page.on('request', (request) => {
    if (!request.url().endsWith('/__windtrace_capture?name=V02-live.json')) return
    const { t, area, hp, kills, parries } = request.postDataJSON()
    console.log('Field progress', JSON.stringify({ t, area, hp, kills, parries }))
  })
  const journey = page.waitForResponse(
    (reply) => reply.url().endsWith('/__windtrace_capture?name=V03-journey.json'),
    { timeout: 140_000 },
  )
  await page.goto(url + '/?qa=acceptance&fast=1', { waitUntil: 'domcontentloaded' })
  await page.evaluate(async () => {
    const { Film } = await import('/src/render/film.ts')
    const render = Film.prototype.render
    let frames = 0
    // The full field replay keeps running the fixed combat steps between sampled draws.
    Film.prototype.render = function (...args) {
      if (frames++ % 24 === 0) render.apply(this, args)
    }
  })
  const { result, time, uniqueKills, kills, parries, counters, hp, visited, spawned } =
    (await journey).request().postDataJSON()
  console.log(JSON.stringify({ result, time, kills, parries, counters, hp, visited, spawned }))
  assert.deepEqual(failedChecks, [], JSON.stringify(failedChecks))
  assert.equal(result, 'won')
  assert.equal(spawned, 13)
  assert.equal(new Set(uniqueKills).size, spawned)
  assert.equal(visited.length, 6)
  assert.ok(kills.filter((enemy) => enemy.area === '三连断拱门').length >= 3)
  assert.deepEqual(errors, [], 'Chrome reported console, WebGL or JavaScript errors')
  if (failures.length) throw new AggregateError(failures, 'The combat checks failed')
} finally {
  await browser.close()
}
