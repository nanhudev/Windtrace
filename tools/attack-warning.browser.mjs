import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { launch, url } from './browser.mjs'
import { sampleCombatPerformance, verifyDuel } from './duel.browser.mjs'

const { browser, page } = await launch()
page.setDefaultTimeout(35_000)
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
page.on('console', (message) => {
  if (message.type() !== 'error' && !/INVALID_(VALUE|OPERATION|ENUM)|shader error/i.test(message.text())) return
  errors.push(message.text())
  console.error(message.text())
})

const waitForStage = (stage) =>
  page.waitForFunction((value) => window.warningCheck.hold === value, stage)
const resume = () => page.evaluate(() => { window.warningCheck.hold = '' })
const nextFrame = async () => {
  await page.waitForFunction(() => window.warningCheck.frame !== null)
  return page.evaluate(() => window.warningCheck.frame)
}
const saveFrame = (stage, data) => {
  const name = stage.startsWith('wind-slash-') ? stage : 'attack-warning-' + stage
  return writeFile('QA/' + name + '.png', Buffer.from(data.split(',')[1], 'base64'))
}

async function capture(stage) {
  await waitForStage(stage)
  const withCue = await nextFrame()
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
      const difference = Math.max(
        Math.abs(shown[i] - hidden[i]),
        Math.abs(shown[i + 1] - hidden[i + 1]),
        Math.abs(shown[i + 2] - hidden[i + 2]),
      )
      if (difference >= 38) count++
    }
    return count
  }, { withCue, withoutCue, point })
  assert.ok(changed >= 20, stage + ' must read in the rendered image: ' + changed)
  console.log(stage + ' visible in ' + changed + ' contrasting pixels')
  return changed
}

async function verifyTrial() {
  await page.goto(url)
  const practice = page.getByRole('button', { name: /防反试炼/ })
  await practice.waitFor()
  await page.evaluate(async () => {
    const [{ Run }, { Film }, { WIND_SLASH_STAGE }, { Sound }] = await Promise.all([
      import('/src/game/run.ts'),
      import('/src/render/film.ts'),
      import('/src/core/config.ts'),
      import('/src/game/audio.ts'),
    ])
    const tick = Run.prototype.tick
    const render = Film.prototype.render
    const check = window.warningCheck = {
      next: 'charge', hold: '', chargeAt: null, flashAt: null, frame: null,
      renderNext: false, anchorError: {}, cues: 0,
    }
    const cue = Sound.prototype.cue
    Sound.prototype.cue = function (...args) {
      check.cues++
      cue.apply(this, args)
    }
    // Only draw the measured frames. The trial still advances through its own simulation and inputs.
    Film.prototype.render = function (...args) {
      if (check.benchmark) return render.apply(this, args)
      if (!check.renderNext) return
      check.renderNext = false
      render.apply(this, args)
      if (check.marker && (check.hold === 'charge' || check.hold === 'flash' || check.marker.isSprite)) {
        const p = check.marker.position.clone().project(args[1])
        check.point = { x: (1 + p.x) * this.canvas.width / 2, y: (1 - p.y) * this.canvas.height / 2 }
      } else check.point = null
      check.frame = this.canvas.toDataURL('image/png')
      if (check.marker) {
        check.marker.visible = false
        try {
          render.apply(this, args)
          check.hiddenFrame = this.canvas.toDataURL('image/png')
        } finally {
          check.marker.visible = true
        }
      }
    }
    function hold(stage, next, marker, tip) {
      check.hold = stage
      check.next = next
      check.frame = null
      check.renderNext = true
      check.marker = marker
      if (marker && tip) {
        check.anchorError[stage] = marker.position.distanceTo(tip)
      }
    }

    Run.prototype.tick = function (dt) {
      if (check.hold) return
      tick.call(this, dt)
      if (!this.practice || this.mode !== 'play') return
      const enemy = this.enemies[0]
      const marker = enemy && this.effects.signals.marker(enemy.id)
      if (check.next === 'charge' && marker?.visible && enemy.secondsToCue > 0) {
        check.chargeAt ??= this.elapsed
        if (this.elapsed - check.chargeAt >= 0.07)
          hold('charge', 'flash', marker, enemy.rig.tip)
      } else if (check.next === 'flash' && enemy?.flash && marker?.visible) {
        check.flashAt = this.elapsed
        check.flashTexture = marker.material.uniforms.mode.value
        check.cuesAtFlash = check.cues
        hold('flash', 'parry', marker, enemy.rig.tip)
      } else if (check.next === 'parry') {
        if (this.sword.guardLeft > 0) check.guardAt ??= this.elapsed
        if (this.parries > 0) {
          check.parryAt = this.elapsed
          check.parryFilm = this.film
          check.window = this.sword.window
          check.hp = this.hp
          check.cueDismissed = !marker?.visible
          // Set the target below the execution threshold while exercising the real input path.
          enemy.hp = 10
          enemy.consumeFinish()
          this.trialEnemy = null
          const p = this.physics.pos
          check.reachEnemy = this.spawn('roamer', p.x, p.z - 5.6)
          check.reachEnemy.enter('broken', 20)
          hold('parry', 'execute')
        }
      } else if (check.next === 'execute' && this.windSlashExecuted) {
        const seam = this.scene.children.find((node) => node.visible && node.name.startsWith('wind-slash-seam-'))
        check.execution = {
          stage: this.sword.stage,
          expectedStage: WIND_SLASH_STAGE,
          enemyHp: enemy.hp,
          elapsed: this.elapsed,
          slow: this.slow,
          film: this.film,
        }
        if (seam) hold('wind-slash-seam', 'trail', seam)
      } else if (check.next === 'trail' &&
        this.sword.stage === WIND_SLASH_STAGE && this.sword.phase >= 0.68
      ) {
        check.reachHp = check.reachEnemy.hp
        hold('wind-slash-wave', 'done', this.effects.windSlash.mesh)
      }
    }
  })

  await practice.click()
  console.log('Checking the cue on the first trial attack')
  const chargePixels = await capture('charge')
  await resume()
  const flashPixels = await capture('flash')
  await page.keyboard.press('q')
  await resume()
  await waitForStage('parry')
  await page.getByText('精准防反', { exact: true }).waitFor()
  await page.getByText(/^完美 \+\d+ ms$/).waitFor()
  await saveFrame('parry', await nextFrame())
  const details = await page.evaluate(() => {
    const { chargeAt, flashAt, guardAt, parryAt, parryFilm, window: guardWindow, hp, cueDismissed, anchorError, flashTexture, cuesAtFlash } = window.warningCheck
    return { chargeAt, flashAt, guardAt, parryAt, parryFilm, guardWindow, hp, cueDismissed, anchorError, flashTexture, cuesAtFlash }
  })
  const leadMs = Math.round((details.flashAt - details.chargeAt) * 1000)
  assert.ok(leadMs >= 330 && leadMs <= 350, 'Unexpected cue lead: ' + leadMs)
  assert.equal(details.anchorError.charge, 0, 'Windup glint moved off the weapon tip')
  assert.equal(details.anchorError.flash, 0, 'Bright glint moved off the weapon tip')
  const flashToParryMs = Math.round((details.parryAt - details.flashAt) * 1000)
  const activeGuardToParryMs = Math.round((details.parryAt - details.guardAt) * 1000)
  assert.equal(details.guardWindow, 0.21)
  assert.equal(details.flashTexture, 1)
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

  await page.locator('.battle-hint').getByText('大斜斩').waitFor()
  await page.keyboard.press('e')
  await resume()
  const seamPixels = await capture('wind-slash-seam')
  await page.getByText('斩杀', { exact: true }).waitFor()
  await resume()
  const wavePixels = await capture('wind-slash-wave')
  assert.ok(wavePixels >= 1500, 'The extended wave must read against desaturated scenery')
  const execution = await page.evaluate(() => window.warningCheck.execution)
  assert.equal(execution.stage, execution.expectedStage)
  assert.equal(execution.enemyHp, 0)
  assert.ok(execution.slow > 0 && execution.film > 0.7)
  assert.equal(await page.evaluate(() => window.warningCheck.reachHp), 20)
  await page.getByText('−42 HP', { exact: true }).waitFor()
  console.log(JSON.stringify({ seamPixels, wavePixels, execution, reachDamage: 32 }))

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
  await page.setViewportSize({ width: 480, height: 270 })
  const failedChecks = []
  for (const [mode, receipt] of [
    ['mechanics', 'V03-combat'], ['systems', 'V03-systems'], ['techniques', 'V03-techniques'],
  ]) {
    const response = page.waitForResponse(
      (reply) => reply.url().endsWith('/__windtrace_capture?name=' + receipt + '.json'),
      { timeout: 60_000 },
    )
    await page.goto(url + '/?qa=' + mode)
    const report = (await response).request().postDataJSON()
    const failed = report.cases.filter((c) => !c.pass)
    failedChecks.push(...failed)
    if (failed.length) console.error(JSON.stringify(failed))
    console.log('Browser ' + mode + ' checks passed: ' + report.passed + '/' + report.total)
    for (const { name, pass, detail } of report.cases.filter((item) => /扣合|收刀|白闪首拍|极限闪避|夹击|同帧按下/.test(item.name))) {
      const { events, ...measurements } = detail
      console.log(JSON.stringify({ name, pass, ...measurements }))
    }
  }

  try {
    await verifyDuel(page, url)
  } catch (error) {
    console.error(error)
    failures.push(error)
  }
  await page.setViewportSize({ width: 480, height: 270 })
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
  assert.equal(uniqueKills.length, spawned)
  assert.equal(visited.length, 6)
  assert.ok(kills.filter((enemy) => enemy.area === '三连断拱门').length >= 3)
  assert.deepEqual(errors, [], 'Chrome reported console, WebGL or JavaScript errors')
  if (failures.length) throw new AggregateError(failures, 'The combat checks failed')
} finally {
  await browser.close()
}
