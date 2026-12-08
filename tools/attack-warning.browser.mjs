import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { launch, url } from './browser.mjs'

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
    const drawScene = film.render.bind(film)
    let sceneArgs
    film.render = (...args) => {
      sceneArgs = args
      drawScene(...args)
    }
    const qa = window.steelCheck = {
      game,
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
    const off = qa.draw(glint)
    const canvas = document.createElement('canvas'), context = canvas.getContext('2d', { willReadFrequently: true })
    async function pixels(frame) {
      const bitmap = await createImageBitmap(await (await fetch(frame)).blob())
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      context.drawImage(bitmap, 0, 0)
      bitmap.close()
      return context.getImageData(0, 0, canvas.width, canvas.height).data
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
    const distance = game.trialEnemy.pos.distanceTo(game.physics.pos)
    const carry = game.hero.carry.state
    step(1.16)
    return { distance, carry, hit: game.taken, windup: game.events.some(e => e.name === 'cue') }
  })
  assert.ok(Math.abs(initial.distance - 7.5) < .32 && initial.carry === 'drawn', JSON.stringify(initial))
  assert.equal(initial.hit, 0)
  assert.equal(initial.windup, false)
  await page.evaluate(() => {
    const { step } = window.steelCheck
    step(8, g => g.trialEnemy.flash)
  })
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
    if (parries.length === 1) {
      await capture('steel-parry')
      assert.equal(await page.locator('.parry-clock').isVisible(), true)
    }
  }
  const next = await page.evaluate(() => {
    const { game, step } = window.steelCheck
    step(1.8, g => g.trial.tier === 1)
    return { tier: game.trial.tier, kind: game.trialEnemy.kind, hp: game.hp }
  })
  assert.deepEqual(next, { tier: 1, kind: 'beast', hp: 100 })
  assert.equal(await page.locator('.duel-breath').evaluate(el => getComputedStyle(el).whiteSpace), 'nowrap')

  console.log('Checking the first patrol and posture finisher')
  await key('Escape')
  await page.getByRole('button', { name: '回到标题' }).click()
  await page.getByRole('button', { name: '踏入草原' }).click()
  await page.waitForFunction(() => window.steelCheck.game?.mode === 'play' && !window.steelCheck.game.practice)
  const field = await page.evaluate(() => {
    const { game, step } = window.steelCheck
    const first = game.enemies[0]
    const distance = first.pos.distanceTo(game.physics.pos)
    step(2)
    return { distance, count: game.fieldCount, taken: game.taken, alert: first.alert }
  })
  assert.ok(field.distance >= 16 && field.distance <= 20, JSON.stringify(field))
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
    return { kills: game.kills, health: game.hp, reward: game.rewardHealth,
      events: game.events.map(e => e.name), feedback: game.contactFeedback.kind }
  })
  assert.equal(execution.kills, 1, JSON.stringify(execution))
  assert.ok(execution.health > 62 && execution.reward > 0 && execution.events.includes('riposte-finisher'), JSON.stringify(execution))
  assert.equal(execution.feedback, 'execute')
  await capture('field-cleared')
  assert.equal(await page.locator('.weapon-hud, .insight-hint, .growth, .trial-stats').count(), 0)
  assert.equal(await page.locator('.parry-clock').isVisible(), false)
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ trial: { initial, whitePixels: white.pixels, parries, next }, field, opening, execution, errors }))
} finally {
  await browser.close()
}
