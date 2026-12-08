import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { launch, url } from './browser.mjs'

export async function verifyDuel(page, url) {
  await page.goto(url + '/?qa=traveler')
  await page.waitForFunction(() => !!window.travelerReview)
  await page.getByRole('button', { name: /防反试炼/ }).click()

  await page.evaluate(() => {
    const g = window.travelerReview.g
    const edge = g.hero.tip.clone(), offset = edge.clone()
    const gap = (p, rig) => {
      edge.subVectors(rig.tip, rig.base)
      const t = Math.max(0, Math.min(1, offset.subVectors(p, rig.base).dot(edge) / (edge.lengthSq() || 1)))
      return offset.copy(rig.base).addScaledVector(edge, t).distanceTo(p)
    }
    const samples = window.duelSteelSamples = []
    const contact = g.playContact.bind(g)
    g.playContact = (kind, point, direction, foe) => {
      if (kind === 'parry' && !foe.rangedBeat && !foe.radial && foe.kind !== 'beast') {
        samples.push({ foe: foe.kind, move: foe.beat.style, defender: gap(point, g.hero), attacker: gap(point, foe.rig) })
      }
      return contact(kind, point, direction, foe)
    }
  })

  const start = await page.evaluate(() => {
    const { g, step, render } = window.travelerReview
    const foe = g.trialEnemy
    const p = g.physics.pos
    const init = { distance: Math.hypot(foe.pos.x - p.x, foe.pos.z - p.z), carry: g.hero.carry.state }
    let attacked = false
    for (let frame = 0; frame < 144; frame++) {
      step(1)
      attacked ||= foe.attackLive
    }
    render()
    const stats = document.querySelector('.locale [data-count]')
    const progress = document.createRange()
    progress.selectNodeContents(stats)
    return { ...init, attacked, elapsed: g.elapsed, title: document.querySelector('.locale strong').textContent, progress: stats.textContent, lines: progress.getClientRects().length }
  })
  assert.equal(start.distance, 7.5)
  assert.equal(start.carry, 'drawn')
  assert.equal(start.attacked, false)
  assert.ok(start.title.includes('听风'))
  assert.equal(start.progress, '0 / 3')
  assert.equal(start.lines, 1)
  console.log('Trial entry', JSON.stringify(start))

  const trial = await page.evaluate(() => {
    const { g, step } = window.travelerReview
    const key = code => {
      for (const type of ['keydown', 'keyup']) document.dispatchEvent(new KeyboardEvent(type, { code }))
    }
    const stages = [g.trial.lesson.name], diagnoses = []
    let tier = g.trial.tier, parries = 0
    let danger = 0, dodgePressed = -1
    for (let frame = 0; frame < 8400 && g.mode === 'play' && !g.trial.finished; frame++) {
      const foe = g.trialEnemy, p = g.physics.pos
      if (foe.state === 'chase' && Math.hypot(foe.pos.x - p.x, foe.pos.z - p.z) > 2) {
        // Reproduce the decision to re-enter sword range after spacing or a pushback.
        const x = foe.pos.x + Math.sin(foe.face) * 1.65, z = foe.pos.z + Math.cos(foe.face) * 1.65
        if (g.physics.freeSpawn(x, z)) g.physics.reset(x, z)
      }
      if (foe.flash && !foe.beat.danger) key('KeyQ')
      if (foe.beat.danger && foe.secondsToImpact > 0 && foe.secondsToImpact < .10 &&
          dodgePressed !== foe.serial) {
        dodgePressed = foe.serial
        key('ShiftLeft')
        danger++
      }
      step(1)
      if (g.parries > parries) {
        parries = g.parries
        diagnoses.push(g.timingText)
      }
      if (g.trial.tier !== tier) {
        tier = g.trial.tier
        stages.push(g.trial.lesson.name)
        dodgePressed = -1
      }
    }
    return {
      stages, diagnoses, danger, finished: g.trial.finished, progress: g.trial.progress,
      hp: g.hp, elapsed: g.elapsed, ready: g.trialEnemy?.state,
      evades: g.events.filter(event => event.name === 'perfect-dodge').length,
      breaks: g.events.filter(event => event.name === 'posture-break').length,
    }
  })
  console.log('Trial results', JSON.stringify(trial))
  assert.equal(trial.stages.length, 3)
  assert.equal(trial.finished, true)
  assert.equal(trial.progress, 2)
  assert.ok(trial.danger >= 1 && trial.breaks >= 2)
  assert.ok(trial.diagnoses.length >= 6 && trial.diagnoses.every(text => /^完美 \+\d+ ms$/.test(text)))
  assert.equal(await page.evaluate(() => {
    const { g, step } = window.travelerReview
    step(270)
    return g.mode
  }), 'won')

  const timing = await page.evaluate(() => {
    const { g, step } = window.travelerReview
    g.start(571, true)
    step(160)
    const foe = g.trialEnemy
    g.physics.reset(foe.pos.x, foe.pos.z + 1.61)
    foe.face = 0
    foe.wind()
    const key = () => {
      for (const type of ['keydown', 'keyup']) {
        document.dispatchEvent(new KeyboardEvent(type, { code: 'KeyQ' }))
      }
      step(1)
      return g.timingText
    }
    for (let i = 0; i < 100 && foe.secondsToCue > .075; i++) step(1)
    const early = key()
    for (let i = 0; i < 140 && g.hp === 100; i++) step(1)
    step(10)
    return { early, late: key(), hp: g.hp }
  })
  assert.match(timing.early, /^早了 \d+ ms$/)
  assert.match(timing.late, /^晚了 \d+ ms$/)
  assert.ok(timing.hp < 100)
  console.log('Trial timing', JSON.stringify(timing))

  await page.evaluate(() => {
    const { g, step } = window.travelerReview
    g.start(571)
    step(240)
    // Controlled line of sight and distance for the two input devices.
    const { x, z } = g.physics.pos
    g.spawn('roamer', x, z - 4)
    g.spawn('roamer', x + 1.9, z - 4.5)
    g.spawn('roamer', x - 2.2, z - 4.5)
  })
  await page.keyboard.press('Tab')
  const primary = await page.evaluate(() => {
    const { g, step, render } = window.travelerReview
    step(2)
    render()
    const target = g.lock.target
    if (!target) return { id: null, marker: false }
    const meters = [...document.querySelectorAll('.enemy-meter:not([hidden])')]
    const root = target.rig.root, visible = root.visible
    // The minimal HUD uses the target's own health line as the lock marker.
    // Identify that exact line by its reaction when its actor leaves the view.
    let hidden
    try {
      root.visible = false
      render()
      hidden = meters.filter(meter => meter.hidden)
    } finally {
      root.visible = visible
      render()
    }
    return { id: target.id, marker: hidden.length === 1 && !hidden[0].hidden }
  })
  assert.equal(primary.id, 14)
  assert.equal(primary.marker, true)
  const game = page.locator('#game')
  await game.hover({ position: { x: 280, y: 140 } })
  await page.mouse.wheel(0, 180)
  const secondary = await page.evaluate(() => {
    const { g, step } = window.travelerReview
    step(2)
    return g.lock.target?.id
  })
  assert.equal(secondary, 15)
  await game.click({ button: 'middle', position: { x: 280, y: 140 } })
  assert.equal(await page.evaluate(() => {
    const { g, step } = window.travelerReview
    step(2)
    return g.lock.target
  }), null)

  const check = await page.evaluate(async () => {
    const { g, step, render, film } = window.travelerReview
    const { attacks } = await import('/src/game/enemy-attacks.ts')
    const { camps } = await import('/src/game/field.ts')
    const key = (code, type) => document.dispatchEvent(new KeyboardEvent(type, { code }))
    const press = (code) => { key(code, 'keydown'); key(code, 'keyup') }
    const start = () => {
      g.start(571)
      for (const enemy of g.enemies) enemy.rig.dispose()
      g.enemies.length = 0
      g.hero.carry.draw('manual')
      g.hero.carry.advance(1)
    }
    const ahead = (kind, distance) => g.spawn(kind, g.physics.pos.x, g.physics.pos.z - distance)
    const until = (test, limit = 224) => {
      for (let frame = 0; frame < limit && !test(); frame++) step(1)
      return test()
    }
    start()
    const roamer = ahead('roamer', 1.65)
    roamer.face = 0
    roamer.wind()
    g.defense.posture = .87
    key('KeyQ', 'keydown')
    until(() => g.defense.broken > 0)
    const guard = { hp: g.hp, amount: g.defense.posture, recovery: g.defense.broken, parries: g.parries }
    key('KeyQ', 'keyup')

    start()
    let guardianParries = 0
    for (const attack of attacks.guardian.slice(0, 2)) {
      const steelGuardian = ahead('guardian', 1.64)
      steelGuardian.face = 0
      steelGuardian.wind(attack)
      until(() => steelGuardian.flash)
      press('KeyQ')
      until(() => g.parries > 0)
      guardianParries += g.parries
      start()
    }
    const guardian = ahead('guardian', 1.64)
    guardian.face = 0
    guardian.wind(attacks.guardian[2])
    const colors = new Set()
    const sample = () => {
      const mark = g.effects.signals.marker(guardian.id)
      if (mark) colors.add(mark.material.uniforms.tint.value.getHexString())
    }
    for (let frame = 0; frame < 65; frame++) { step(1); sample() }
    render()
    const dangerFrame = film.canvas.toDataURL('image/png')
    key('KeyQ', 'keydown')
    for (let frame = 0; frame < 124 && g.hp === 100; frame++) { step(1); sample() }
    key('KeyQ', 'keyup')
    const danger = { hp: g.hp, parries: g.parries, colors: [...colors] }

    const evadeWith = (code) => {
      start()
      const e = ahead('guardian', 1.64)
      e.face = 0
      e.wind(attacks.guardian[2])
      until(() => e.secondsToImpact <= (code === 'Space' ? .13 : .065))
      press(code)
      until(() => g.dodgeSlow > 0 || g.hp < 100, 28)
      return { hp: g.hp, open: e.exposed, slow: g.dodgeSlow }
    }
    const dash = evadeWith('ShiftLeft')
    const jump = evadeWith('Space')

    start()
    const first = ahead('roamer', 1.65)
    first.face = 0
    first.wind()
    until(() => first.flash)
    g.defense.posture = .999
    press('KeyQ')
    until(() => first.canFinish)
    const opening = { window: first.duration, posture: first.posture, broken: g.defense.broken }
    g.hp = 65
    g.input.canvas.dispatchEvent(new PointerEvent('pointerdown', { button: 0 }))
    window.dispatchEvent(new PointerEvent('pointerup', { button: 0 }))
    until(() => g.events.some(event => event.name === 'riposte-finisher'))
    const finisher = { hp: g.hp, foeHP: first.hp }

    start()
    const scout = ahead('wisp', 6.5)
    scout.face = 0
    scout.wind()
    const arrowCue = until(() => g.events.some(event => event.name === 'wind-arrow-cue'), 280)
    if (arrowCue) press('KeyQ')
    const reflected = until(() => scout.hp < 42, 240) && g.events.some(event => event.name === 'reflect')
    const arrow = { cue: arrowCue, reflected, hp: g.hp, damage: 42 - scout.hp }

    start()
    g.start(571)
    const boss = g.enemies.find(e => e.kind === 'duelist')
    const outsider = g.enemies.find(e => e.ranged)
    const [x, z] = camps[boss.camp].center
    g.physics.reset(x, z)
    outsider.pos.set(x + 2.8, g.physics.pos.y, z + 2)
    outsider.wind()
    step(2)
    const altar = { isolated: g.duelArena, boss: boss.alert, outsider: outsider.state, attack: outsider.attackLive }
    return { guard, danger, dangerFrame, dash, jump, opening, finisher, altar, arrow, guardianParries }
  })
  const samples = await page.evaluate(() => window.duelSteelSamples)
  for (const kind of ['roamer', 'duelist', 'guardian']) {
    const contacts = samples.filter(s => s.foe === kind)
    assert.ok(contacts.length > 0, 'No confirmed bind against ' + kind)
    const worst = Math.max(...contacts.map(s => Math.max(s.defender, s.attacker)))
    console.log('Bound steel', kind, JSON.stringify({ samples: contacts.length, maxFlashGap: worst }))
    assert.ok(worst < .025, 'Clash left the displayed steel: ' + JSON.stringify(contacts))
  }
  assert.equal(check.guardianParries, 2)
  const { dangerFrame, ...results } = check
  console.log('World combat checks', JSON.stringify(results))
  assert.equal(check.guard.hp, 100)
  assert.equal(check.guard.amount, 1)
  assert.equal(check.guard.recovery, .8)
  assert.equal(check.guard.parries, 0)
  assert.ok(check.danger.hp < 100)
  assert.equal(check.danger.parries, 0)
  assert.deepEqual(check.danger.colors, ['ac493e'])
  for (const { hp, open, slow } of [check.dash, check.jump]) {
    assert.equal(hp, 100)
    assert.ok(open > 0)
    assert.ok(slow >= .39)
  }
  assert.deepEqual(check.arrow, { cue: true, reflected: true, hp: 100, damage: 27 })
  assert.deepEqual(check.altar, { isolated: true, boss: true, outsider: 'returning', attack: false })
  assert.deepEqual(check.opening, { window: 1.8, posture: 1, broken: 0 })
  assert.ok(check.finisher.hp >= 89 && check.finisher.foeHP < 20)
  await writeFile('QA/attack-warning-danger.png', Buffer.from(dangerFrame.split(',')[1], 'base64'))
}

export async function sampleCombatPerformance(page) {
  await page.setViewportSize({ width: 768, height: 432 })
  // Measure the normal clock and renderer; the deterministic review intentionally has no animation loop.
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  const practice = page.locator('[data-action="practice"]')
  await practice.waitFor({ state: 'visible', timeout: 90_000 })
  // Start the telemetry sample through the menu handler without waiting on extra
  // compositor frames between scroll, pointer move and click on software GPUs.
  await practice.dispatchEvent('click')
  await page.keyboard.press('F3')
  await page.waitForFunction(() => document.querySelector('#debug')?.textContent.includes('FPS'), null, { timeout: 90_000 })
  const result = await page.evaluate(() => new Promise(resolve => {
    const canvas = document.querySelector('#game')
    const gl = canvas.getContext('webgl2')
    const info = gl?.getExtension('WEBGL_debug_renderer_info')
    const intervals = []
    let first, last
    const sample = (time) => {
      first ??= time
      if (last !== undefined) intervals.push(time - last)
      last = time
      if (time - first < 3500 || (intervals.length < 8 && time - first < 12_000)) return requestAnimationFrame(sample)
      const sorted = intervals.sort((a, b) => a - b)
      resolve({
        frames: intervals.length, fps: intervals.length * 1000 / (time - first),
        p95: sorted[Math.max(0, Math.ceil(sorted.length * .95) - 1)],
        resolution: [canvas.width, canvas.height],
        renderer: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown',
        f3: document.querySelector('#debug').textContent,
      })
    }
    requestAnimationFrame(sample)
  }))
  console.log('Full-render trial performance', JSON.stringify(result))
  assert.ok(result.frames > 0 && Number.isFinite(result.p95))
  assert.match(result.f3, /FPS/)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { browser, page } = await launch({ width: 960, height: 540 })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error' || /INVALID_(VALUE|OPERATION|ENUM)|shader error/i.test(message.text()))
      errors.push(message.text())
  })
  await page.addInitScript(() => localStorage.setItem('windtrace.preferences.v1', JSON.stringify({
    quality: 0, resolutionScale: .70, lookMode: 'drag', contactAO: false, cloudShadows: false,
  })))
  try {
    await verifyDuel(page, url)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}
