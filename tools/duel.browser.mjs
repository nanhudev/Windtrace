import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'

export async function verifyDuel(page, url) {
  await page.goto(url + '/?qa=traveler')
  await page.waitForFunction(() => !!window.travelerReview)
  await page.getByRole('button', { name: /防反试炼/ }).click()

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
    const stats = document.querySelector('.duel-breath')
    return { ...init, attacked, elapsed: g.elapsed, wrap: getComputedStyle(stats).whiteSpace }
  })
  assert.equal(start.distance, 7.5)
  assert.equal(start.carry, 'drawn')
  assert.equal(start.attacked, false)
  assert.equal(start.wrap, 'nowrap')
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
    g.spawn('roamer', 0, 1)
    g.spawn('roamer', 1.9, 0.5)
    g.spawn('roamer', -2.2, 0.5)
  })
  await page.keyboard.press('Tab')
  const primary = await page.evaluate(() => {
    const { g, step, render } = window.travelerReview
    step(2)
    render()
    const mark = g.scene.getObjectByName('combat-lock-diamond')
    return { id: g.lock.target?.id, marker: mark.visible && mark.material.isShaderMaterial }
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
    const { DuelDefense } = await import('/src/game/duel.ts')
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
    const until = (test, limit = 224) => {
      for (let frame = 0; frame < limit && !test(); frame++) step(1)
      return test()
    }
    start()
    const roamer = g.spawn('roamer', 0, 3.35)
    roamer.face = 0
    roamer.wind()
    g.defense.posture = .87
    key('KeyQ', 'keydown')
    until(() => g.defense.broken > 0)
    const guard = { hp: g.hp, amount: g.defense.posture, recovery: g.defense.broken, parries: g.parries }
    key('KeyQ', 'keyup')

    start()
    const guardian = g.spawn('guardian', 0, 3.36)
    guardian.face = 0
    guardian.wind(attacks.guardian[2])
    const styles = new Set()
    const sample = () => {
      const mode = g.effects.signals.marker(guardian.id)?.material.uniforms.mode.value
      if (mode !== undefined) styles.add(mode)
    }
    step(18)
    sample()
    render()
    const dangerFrame = film.canvas.toDataURL('image/png')
    key('KeyQ', 'keydown')
    for (let frame = 0; frame < 124 && g.hp === 100; frame++) { step(1); sample() }
    key('KeyQ', 'keyup')
    const danger = { hp: g.hp, parries: g.parries, styles: [...styles] }

    const evadeWith = (code) => {
      start()
      const e = g.spawn('guardian', 0, 3.36)
      e.face = 0
      e.wind(attacks.guardian[2])
      until(() => e.secondsToImpact <= (code === 'Space' ? .13 : .065))
      press(code)
      until(() => g.dodgeSlow > 0 || g.hp < 100, 28)
      return { wind: g.defense.wind, hp: g.hp, open: e.exposed, slow: g.dodgeSlow }
    }
    const dash = evadeWith('ShiftLeft')
    const jump = evadeWith('Space')

    start()
    g.hp = 38
    press('KeyH')
    step(71)
    const beforeHeal = g.hp
    step(2)
    const heal = { beforeHeal, hp: g.hp, charges: g.defense.charges, save: g.checkpoint()?.breath }
    const stock = new DuelDefense()
    stock.charges = 1
    for (let i = 0; i < 4; i++) stock.kill()
    for (let i = 0; i < 3; i++) stock.parry()
    const refills = stock.charges

    start()
    const first = g.spawn('roamer', 0, 3.35)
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
    const finisher = { hp: g.hp, wind: g.defense.wind, foeHP: first.hp }

    start()
    const scout = g.spawn('wisp', 0, -1.5)
    scout.face = 0
    scout.wind()
    const arrowCue = until(() => g.events.some(event => event.name === 'wind-arrow-cue'), 280)
    if (arrowCue) press('KeyQ')
    const reflected = until(() => scout.hp < 42, 240) && g.events.some(event => event.name === 'reflect')
    const arrow = { cue: arrowCue, reflected, hp: g.hp, damage: 42 - scout.hp }

    start()
    const unseen = g.spawn('roamer', -3.4, 10.5)
    unseen.face = Math.PI
    unseen.wind()
    step(1)
    render()
    const offscreen = g.effects.signals.edgeVisible
    g.start(571)
    const boss = g.enemies.find(e => e.kind === 'duelist')
    const outsider = g.enemies.find(e => e.ranged)
    const [x, z] = camps[boss.camp].center
    g.physics.reset(x, z)
    outsider.pos.set(x + 2.8, g.physics.pos.y, z + 2)
    outsider.wind()
    step(2)
    const altar = { isolated: g.duelArena, boss: boss.alert, outsider: outsider.state, attack: outsider.attackLive }
    return { guard, danger, dangerFrame, dash, jump, heal, refills, opening, finisher, offscreen, altar, arrow }
  })
  const { dangerFrame, ...results } = check
  console.log('World combat checks', JSON.stringify(results))
  assert.equal(check.guard.hp, 100)
  assert.equal(check.guard.amount, 1)
  assert.equal(check.guard.recovery, .8)
  assert.equal(check.guard.parries, 0)
  assert.ok(check.danger.hp < 100)
  assert.equal(check.danger.parries, 0)
  assert.deepEqual(check.danger.styles, [2])
  for (const { hp, wind, open, slow } of [check.dash, check.jump]) {
    assert.equal(hp, 100)
    assert.equal(wind, 38)
    assert.ok(open > 0)
    assert.ok(slow >= .39)
  }
  assert.equal(check.heal.beforeHeal, 38)
  assert.equal(check.heal.hp, 78)
  assert.equal(check.heal.charges, 2)
  assert.equal(check.heal.save.charges, 2)
  assert.equal(check.refills, 3)
  assert.equal(check.offscreen, true)
  assert.deepEqual(check.arrow, { cue: true, reflected: true, hp: 100, damage: 27 })
  assert.deepEqual(check.altar, { isolated: true, boss: true, outsider: 'returning', attack: false })
  assert.deepEqual(check.opening, { window: 1.8, posture: 1, broken: 0 })
  assert.ok(check.finisher.hp >= 89 && check.finisher.wind >= 52 && check.finisher.foeHP < 20)
  await writeFile('QA/attack-warning-danger.png', Buffer.from(dangerFrame.split(',')[1], 'base64'))
}

export async function sampleCombatPerformance(page) {
  await page.setViewportSize({ width: 768, height: 432 })
  const result = await page.evaluate(() => new Promise(resolve => {
    const check = window.warningCheck
    check.next = 'done'
    check.hold = ''
    check.benchmark = true
    for (const type of ['keydown', 'keyup']) {
      document.dispatchEvent(new KeyboardEvent(type, { code: 'F3' }))
    }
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
      check.benchmark = false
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
