import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { launch, url } from './browser.mjs'
import { sampleCombatPerformance, verifyDuel } from './duel.browser.mjs'

const { browser, page } = await launch({ width: 960, height: 540 })
page.setDefaultTimeout(40_000)
const errors = []
page.on('pageerror', error => errors.push(error.message))
page.on('console', message => {
  if (message.type() === 'error' || /INVALID_(VALUE|OPERATION|ENUM)|shader error/i.test(message.text()))
    errors.push(message.text())
})

async function rig() {
  await page.evaluate(async () => {
    const { g: game, step, render, film } = window.travelerReview
    const { TUNE } = await import('/src/core/config.ts')
    const { contactTime, cueLead } = await import('/src/game/enemy-attacks.ts')
    const emitCue = game.sound.cue.bind(game.sound)
    game.sound.cue = (...args) => { qa.cueCount++; return emitCue(...args) }
    const drawScene = film.render.bind(film)
    let sceneArgs
    film.render = (...args) => {
      sceneArgs = args
      qa.camera = args[1]
      drawScene(...args)
    }
    const qa = window.steelCheck = {
      game, cueCount: 0, tickMs: TUNE.step * 1000,
      windupToFlash: beat => (contactTime(beat) - cueLead) * 1000,
      draw(hidden) {
        if (!hidden) render()
        else {
          hidden.visible = false
          try { drawScene(...sceneArgs) } finally { hidden.visible = true }
        }
        return film.canvas.toDataURL('image/png')
      },
    }
    qa.tick = () => step(1)
    qa.step = (seconds, until) => {
      for (let remaining = Math.round(seconds / TUNE.step); remaining > 0; remaining--) {
        qa.tick()
        if (until?.(qa.game)) break
      }
    }
  })
}

async function capture(name, cue = false) {
  const frame = await page.evaluate(async (measureCue) => {
    const qa = window.steelCheck
    const game = qa.game, enemy = game.enemies.find(e => game.effects.signals.marker(e.id))
    const glint = enemy && game.effects.signals.marker(enemy.id)
    const image = qa.draw()
    if (!measureCue || !glint) return { image, pixels: 0, anchored: false }
    const projection = glint.position.clone().project(qa.camera)
    const off = qa.draw(glint)
    const canvas = document.createElement('canvas'), context = canvas.getContext('2d', { willReadFrequently: true })
    async function pixels(frame) {
      const bitmap = await createImageBitmap(await (await fetch(frame)).blob())
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      context.drawImage(bitmap, 0, 0)
      bitmap.close()
      const x = Math.round((1 + projection.x) * canvas.width / 2)
      const y = Math.round((1 - projection.y) * canvas.height / 2)
      return context.getImageData(x - 32, y - 32, 64, 64).data
    }
    const [lit, dark] = await Promise.all([pixels(image), pixels(off)])
    let changed = 0
    for (let i = 0; i < lit.length; i += 4)
      if (Math.abs(lit[i] - dark[i]) + Math.abs(lit[i + 1] - dark[i + 1]) + Math.abs(lit[i + 2] - dark[i + 2]) >= 35) changed++
    return { image, pixels: changed, anchored: glint.position.distanceTo(enemy.rig.tip) < .005 }
  }, cue)
  await writeFile('QA/attack-warning-' + name + '.png', Buffer.from(frame.image.split(',')[1], 'base64'))
  return frame
}

async function key(code) { await page.keyboard.press(code) }

// Opt-in long-running audits. The PR smoke path exercises real trial and field controls.
async function extended() {
  await page.setViewportSize({ width: 480, height: 270 })
  const failedChecks = []
  for (const [mode, receipt] of [
    ['mechanics', 'V03-combat'], ['systems', 'V03-systems'],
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
}

async function benchmark() {
  const receipt = page.waitForResponse(reply => reply.url().endsWith('/__windtrace_capture?name=V03-performance.json'),
    { timeout: 180_000 })
  await page.goto(url + '/?qa=benchmark', { waitUntil: 'domcontentloaded' })
  const { performance: data } = (await receipt).request().postDataJSON()
  assert.ok(data.frames > 0 && data.maxCalls > 0 && data.maxTris > 0, JSON.stringify(data))
  console.log('Combat benchmark', JSON.stringify(data))
}

try {
  await page.addInitScript(() => {
    localStorage.setItem('windtrace.introSeen.v1', '1')
    localStorage.setItem('windtrace.preferences.v1', JSON.stringify({
      quality: 0, resolutionScale: .7, lookMode: 'drag', contactAO: false, cloudShadows: false,
    }))
  })
  await page.goto(url + '/?qa=traveler', { waitUntil: 'domcontentloaded' })
  const practice = page.getByRole('button', { name: /防反试炼/ })
  await practice.waitFor()
  await page.waitForFunction(() => !!window.travelerReview)
  console.log('Checking the trial entrance and blade cues')
  await rig()
  await practice.click()
  await page.waitForFunction(() => window.steelCheck.game?.practice)
  const initial = await page.evaluate(() => {
    const { game, step } = window.steelCheck
    const distance = Math.hypot(game.trialEnemy.pos.x - game.physics.pos.x, game.trialEnemy.pos.z - game.physics.pos.z)
    const carry = game.hero.carry.state
    step(1.16)
    return { distance, carry, hit: game.taken, windup: game.events.some(e => e.name === 'cue') }
  })
  assert.ok(Math.abs(initial.distance - 7.5) < .32 && initial.carry === 'drawn', JSON.stringify(initial))
  assert.equal(initial.hit, 0)
  assert.equal(initial.windup, false)
  const cue = await page.evaluate(() => {
    const { game, step } = window.steelCheck
    step(8, g => g.trialEnemy.state === 'windup')
    const windup = game.elapsed - game.trialEnemy.timer
    step(2, g => g.trialEnemy.secondsToCue <= .22 && !!g.effects.signals.marker(g.trialEnemy.id))
    const mark = game.effects.signals.marker(game.trialEnemy.id)
    return { windup, charge: mark?.material.uniforms.tint.value.getHexString(), error: mark?.position.distanceTo(game.trialEnemy.rig.tip) }
  })
  assert.ok(cue.error < .005, JSON.stringify(cue))
  await capture('charge', true)
  const flash = await page.evaluate(() => {
    const { game, step } = window.steelCheck
    step(2, g => g.trialEnemy.flash)
    const qa = window.steelCheck
    return { color: game.effects.signals.marker(game.trialEnemy.id)?.material.uniforms.tint.value.getHexString(),
      time: game.elapsed, authored: qa.windupToFlash(game.trialEnemy.beat), tick: qa.tickMs, sounds: qa.cueCount }
  })
  assert.equal(flash.color, 'dce1e2')
  assert.notEqual(cue.charge, flash.color)
  assert.equal(flash.sounds, 1)
  const windupMs = (flash.time - cue.windup) * 1000
  assert.ok(Math.abs(windupMs - flash.authored) <= flash.tick, JSON.stringify({ windupMs, flash }))
  const white = await capture('steel-tip', true)
  assert.ok(white.anchored && white.pixels >= 6, JSON.stringify({ anchored: white.anchored, contrastingPixels: white.pixels }))
  const parries = []
  for (const code of ['q', 'MouseRight', 'q']) {
    if (parries.length) {
      await page.evaluate(() => window.steelCheck.step(8, g => g.trialEnemy.flash))
    }
    if (code === 'MouseRight') await page.mouse.click(480, 270, { button: 'right' })
    else await key(code)
    const result = await page.evaluate(() => {
      const { game, step } = window.steelCheck
      const previous = game.parries, source = game.trialEnemy, whiteAt = source.whiteAt
      step(1.5, g => g.parries > previous || g.taken > 0)
      return { parries: game.parries, delay: Math.round((game.elapsed - whiteAt) * 1000),
        stop: game.stop, window: game.sword.window, posture: source.posture, timing: game.timingText }
    })
    parries.push(result)
    assert.equal(result.parries, parries.length, JSON.stringify(result))
    assert.ok(result.delay >= 220 && result.delay <= 250 && result.window === .21 && result.stop >= .074, JSON.stringify(result))
    assert.ok((parries.length === 3 || result.posture > .9) && result.timing.startsWith('完美'), JSON.stringify(result))
    if (parries.length === 1) await capture('steel-parry')
  }
  const next = await page.evaluate(() => {
    const { game, step } = window.steelCheck
    step(1.8, g => g.trial.tier === 1)
    return { tier: game.trial.tier, kind: game.trialEnemy.kind, hp: game.hp }
  })
  assert.deepEqual(next, { tier: 1, kind: 'beast', hp: 100 })
  await page.evaluate(() => window.travelerReview.render())
  assert.equal(await page.locator('.locale [data-count]').textContent(), '0 / 3')

  console.log('Checking the first patrol and posture finisher')
  await key('Escape')
  await page.getByRole('button', { name: '回到标题' }).click()
  await page.getByRole('button', { name: '踏入草原' }).click()
  await page.waitForFunction(() => window.steelCheck.game?.mode === 'play' && !window.steelCheck.game.practice)
  const field = await page.evaluate(async () => {
    const { game, step } = window.steelCheck
    const { camps, fixedPosts } = await import('/src/game/field.ts')
    const { meadowSpawn } = await import('/src/world/terrain.ts')
    const first = game.enemies[0], player = game.physics.pos
    const [kind, x, z] = fixedPosts[first.id - 1].post
    const distance = Math.hypot(first.pos.x - player.x, first.pos.z - player.z)
    const spawnError = Math.hypot(player.x - meadowSpawn.x, player.z - meadowSpawn.z)
    const postError = Math.hypot(first.pos.x - x, first.pos.z - z)
    const patrol = first.kind === kind && first.camp === fixedPosts[first.id - 1].camp
    step(2)
    return { distance, spawnError, postError, patrol, sight: camps[first.camp].sight,
      count: game.fieldCount, taken: game.taken, alert: first.alert }
  })
  assert.ok(field.spawnError < .02 && field.postError < 1 && field.patrol && field.distance > field.sight, JSON.stringify(field))
  assert.equal(field.count, 13)
  assert.equal(field.taken, 0)
  assert.equal(field.alert, false)

  // Use the normal first camp and inputs, with deterministic positions for a repeatable camera and hit check.
  await page.evaluate(() => {
    const { game, step } = window.steelCheck
    const enemy = game.enemies[0]
    game.physics.reset(enemy.pos.x, enemy.pos.z + 1.88)
    enemy.face = 0
    enemy.wake()
    game.hp = 62
    step(6, g => g.events.some(e => e.name === 'cue' && e.id === enemy.id))
  })
  await key('Tab')
  await key('q')
  const opening = await page.evaluate(() => {
    const { game, step } = window.steelCheck
    step(.70, g => g.parries > 0)
    return { locked: game.lock.target?.id, parries: game.parries, target: game.finishTarget?.id }
  })
  assert.ok(opening.locked && opening.parries === 1 && opening.target === opening.locked, JSON.stringify(opening))
  await capture('field-opening')
  await page.mouse.click(480, 270)
  const execution = await page.evaluate(() => {
    const { game, step } = window.steelCheck
    step(.84, g => g.kills > 0)
    return { kills: game.kills, health: game.hp,
      events: game.events.map(e => e.name), feedback: game.contactFeedback.kind }
  })
  assert.equal(execution.kills, 1, JSON.stringify(execution))
  assert.ok(execution.health === 86 && execution.events.includes('riposte-finisher'), JSON.stringify(execution))
  assert.equal(execution.feedback, 'execute')
  await capture('field-cleared')
  assert.equal(await page.locator('.weapon-hud, .insight-hint, .growth').count(), 0)
  console.log(JSON.stringify({ trial: { initial, windupMs, whitePixels: white.pixels, parries, next }, field, opening, execution, errors }))
  await sampleCombatPerformance(page)
  if (process.argv.includes('--duel')) await verifyDuel(page, url)
  if (process.argv.includes('--extended')) await extended()
  if (process.argv.includes('--performance')) await benchmark()
  assert.deepEqual(errors, [], 'Chrome reported console, WebGL or JavaScript errors')
} finally {
  await browser.close()
}
