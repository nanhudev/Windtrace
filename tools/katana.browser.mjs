import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { launch, url } from './browser.mjs'

// Start Vite, then run WINDTRACE_URL=http://127.0.0.1:5173 node tools/katana.browser.mjs.
const dir = process.env.WINDTRACE_KATANA_QA_DIR || 'QA/katana'
await mkdir(dir, { recursive: true })
const { browser, page } = await launch({ width: 960, height: 540 })
const middleware = process.env.WINDTRACE_QA_MIDDLEWARE === '1'
  ? await import('./traveler-qa-vite.mjs').then(m => m.mountReview(page, url))
  : undefined
const errors = [], result = {}
page.on('pageerror', e => errors.push(e.message))
page.on('console', m => {
  if (m.type() === 'error' || /INVALID_(VALUE|OPERATION|ENUM)|shader error/i.test(m.text())) {
    errors.push(m.text()); console.error(m.text())
  }
})
const press = key => page.keyboard.press(key)
const click = button => page.mouse.click(480, 270, { button })
const ticks = n => page.evaluate(n => travelerReview.step(n), n)
const reset = () => page.evaluate(() => { travelerReview.g.start(817); travelerReview.step(2) })
const state = () => page.evaluate(() => {
  const { g } = travelerReview
  return { state: g.hero.carry.state, phase: g.hero.carry.phase, stage: g.sword.stage, attack: g.sword.phase,
    guard: g.sword.guardLeft, dodge: g.dodgeTime, speed: g.physics.vel.length(), slides: g.hero.scabbard.sliding,
    seat: g.events.filter(e => e.name === 'seat').length }
})
async function frame(name, view) {
  const jpg = await page.evaluate(view => katanaReview.photo(view), view)
  await writeFile(join(dir, name + '.jpg'), Buffer.from(jpg, 'base64'))
}
try {
  await page.addInitScript(() => {
    localStorage.setItem('windtrace.introSeen.v1', '1')
    localStorage.setItem('windtrace.preferences.v1', JSON.stringify({
      quality: 0, resolutionScale: .84, lookMode: 'drag', contactAO: false, cloudShadows: false,
    }))
  })
  await page.goto(url + '/?qa=traveler', { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => !!window.travelerReview, undefined, { timeout: 120000 })
  await page.locator('#loading').waitFor({ state: 'hidden', timeout: 90000 })
  await page.locator('[data-action="start"]').click()
  await page.waitForFunction(() => travelerReview.g.mode === 'play')
  const config = await page.evaluate(async () => {
    const { PerspectiveCamera, Vector3, height } = await import('/tools/traveler-qa-entry.mjs')
    const { IAI_STAGE, TUNE } = await import('/src/core/config.ts')
    const { sheathPhases } = await import('/src/actors/scabbard.ts')
    const { g, film, render } = travelerReview
    const camera = new PerspectiveCamera(34, innerWidth / innerHeight, .04, TUNE.camera.far)
    const eye = new Vector3(), target = eye.clone(), normal = eye.clone()
    window.katanaReview = {
      gaps(enemy) {
        const point = g.contactFeedback.point
        const distance = rig => {
          const edge = rig.tip.clone().sub(rig.base)
          const t = Math.max(0, Math.min(1, point.clone().sub(rig.base).dot(edge) / edge.lengthSq()))
          return rig.base.clone().addScaledVector(edge, t).distanceTo(point)
        }
        return { defenderGap: distance(g.hero), attackerGap: distance(enemy.rig),
          pointToTip: point.distanceTo(enemy.rig.tip), tipToHand: enemy.rig.tip.distanceTo(g.hero.nodes.HandR.getWorldPosition(new Vector3())),
          bladeLength: g.hero.tip.distanceTo(g.hero.base) }
      },
      photo(view, side=0, pixelsOnly=false) {
      const h = g.hero, n = h.nodes
      n.Weapon.updateWorldMatrix(true, false)
      camera.up.set(0, 1, 0)
      if (view === 'blade' || view === 'reverse') {
        target.lerpVectors(h.base, h.tip, .44)
        normal.set(0, view === 'blade' ? 1 : -1, 0).transformDirection(n.Weapon.matrixWorld)
        eye.copy(target).addScaledVector(normal, 2.30)
        eye.y = Math.max(eye.y, height(eye.x, eye.z) + .32)
        if (eye.distanceTo(target) < 1.65) {
          normal.y = .18; normal.normalize()
          eye.copy(target).addScaledVector(normal, 2.30)
        }
        // The long axis reads across the frame so the separate blade planes remain visible.
        camera.up.set(1, 0, 0).transformDirection(n.Weapon.matrixWorld)
        if (camera.up.y < 0) camera.up.negate()
      } else if (view === 'mouth') {
        n.Mouth.getWorldPosition(target)
        const angles = [[1,.75,.48], [.73,.5,-.82], [1,-.15,.12], [-.45,.85,-1]]
        eye.fromArray(angles[side]).transformDirection(h.root.matrixWorld).multiplyScalar(.82).add(target)
      } else if (view === 'encounter') {
        const foe = g.trialEnemy || g.lock.target || g.enemies[0]
        const line = normal.subVectors(foe.pos, h.root.position)
        line.y = 0; line.normalize()
        target.lerpVectors(h.root.position, foe.pos, .5); target.y += 1.03
        target.lerp(g.contactFeedback.point, .12)
        eye.set(line.z * 4.4 - line.x * .5, .70, -line.x * 4.4 - line.z * .5).add(target)
      } else {
        target.copy(h.root.position); target.y += 1.1
        target.lerp(h.tip, .16)
        h.root.localToWorld(eye.set(-3.06, 1.62, 3.92))
      }
      camera.position.copy(eye); camera.lookAt(target); camera.updateMatrixWorld()
      // Freeze the severed body at the same fixed tick as the blade and contact flash.
      g.fragments.render(1)
      render(camera)
      if (pixelsOnly) {
        const sample = document.createElement('canvas'); sample.width = sample.height = 120
        const ctx = sample.getContext('2d')
        ctx.drawImage(film.canvas, (film.canvas.width-120)/2, (film.canvas.height-120)/2, 120, 120, 0, 0, 120, 120)
        return ctx.getImageData(0, 0, 120, 120).data
      }
      return film.canvas.toDataURL('image/jpeg', .93).split(',')[1]
    } }
    return { iai: IAI_STAGE, step: TUNE.step, sheath: TUNE.carry.sheath, phase: sheathPhases }
  })
  console.log('Checking the blade, draw and seated fit')
  await reset()
  await press('r'); await ticks(1)
  assert.equal((await state()).state, 'drawing')
  await ticks(33)
  assert.equal((await state()).state, 'drawn')
  await frame('01-cold-steel', 'blade')
  await page.keyboard.down('q'); await ticks(28)
  await frame('02-reverse-face', 'reverse')
  await page.keyboard.up('q'); await ticks(80)

  await press('r'); await ticks(1)
  const sheath = await page.evaluate(({ step: h, sheath: duration }) => {
    const { g, step } = travelerReview, n = g.hero.nodes
    const p = g.hero.base.clone(), q = p.clone(), curve = []
    let worstGrip = 0, torsoClearance = Infinity, axialError = 0, guidedTicks = 0
    let minTipAboveBottom = Infinity, worstPhase = 0
    for (let i = 0; i < Math.ceil(duration / h) + 4; i++) {
      if (g.hero.carry.state === 'sheathing') {
        const phase = g.hero.carry.phase
        if (phase > .5 && phase < .86 && n.Weapon.parent === n.Sheath) {
          axialError = Math.max(axialError, Math.hypot(n.Weapon.position.x, n.Weapon.position.z))
          const gripGap = n.HandR.getWorldPosition(p).distanceTo(n.Weapon.getWorldPosition(q))
          if (gripGap > worstGrip) { worstGrip = gripGap; worstPhase = phase }
          n.Sheath.worldToLocal(q.copy(g.hero.tip))
          minTipAboveBottom = Math.min(minTipAboveBottom, q.y - n.SayaEnd.position.y)
          guidedTicks++
        }
        for (let k = 0; k <= 40; k++) {
          n.Chest.worldToLocal(p.lerpVectors(g.hero.base, g.hero.tip, k / 40))
          if (p.y > -.12 && p.y < .31) torsoClearance = Math.min(torsoClearance, Math.hypot(p.x / .165, p.z / .112))
        }
        curve.push([phase, g.hero.scabbard.sliding])
      }
      step(1)
    }
    const beats = g.events.filter(e => ['flick', 'slide', 'seat'].includes(e.name)).map(e => e.name)
    return { torsoClearance, axialError, guidedTicks, minTipAboveBottom, worstGrip, worstPhase, beats,
      state: g.hero.carry.state, curve }
  }, config)
  assert.equal(sheath.state, 'sheathed')
  assert.equal(sheath.beats.filter(x => x === 'seat').length, 1)

  result.sheath = sheath
  await press('r'); await ticks(35); await press('r')
  const latch = await page.evaluate(() => {
    const { g, step } = travelerReview
    const count = g.events.filter(e => e.name === 'seat').length
    for (let i=0; i<165; i++) {
      step(1)
      if (g.events.filter(e => e.name === 'seat').length > count) return g.hero.carry.phase
    }
    return -1
  })
  assert.ok(latch >= config.phase.seat && latch < config.phase.seat + config.step / config.sheath)
  const gleam = await page.evaluate(() => {
    const { g } = travelerReview
    const glare = g.effects.signals.stream.material.uniforms.glare
    const brightness = glare.value
    let best = { pixels: 0, side: 0 }
    for (let side=0; side<4; side++) {
      const on = katanaReview.photo('mouth', side, true)
      glare.value = 0
      const off = katanaReview.photo('mouth', side, true)
      glare.value = brightness
      let pixels = 0
      for (let i=0; i<on.length; i+=4)
        if (Math.abs(on[i]-off[i])+Math.abs(on[i+1]-off[i+1])+Math.abs(on[i+2]-off[i+2]) > 28) pixels++
      if (pixels > best.pixels) best = { pixels, side }
      if (pixels > 12) break
    }
    return { ...best, jpg: katanaReview.photo('mouth', best.side) }
  })
  result.latch = { phase:latch, visiblePixels:gleam.pixels }
  await writeFile(join(dir, '03-latch.jpg'), Buffer.from(gleam.jpg, 'base64'))

  console.log('Checking return interruptions and every link of the attack chain')
  result.interrupts = []
  // Combat and dodge inputs interrupt on the first fixed tick. Locomotion
  // continues underneath the upper-body return and latches exactly once.
  for (const [fraction, action] of [[.03,'left'], [.21,'right'], [.48,'w'], [.55,'q'], [.71,'Shift'],
    [.80,'left'], [.86,'d'], [.94,'right']]) {
    await reset(); await press('r'); await ticks(35); await press('r')
    await ticks(Math.floor(config.sheath * fraction / config.step))
    const before = await state()
    assert.equal(before.state, 'sheathing')
    const motion = action === 'w' || action === 'd'
    if (motion) await page.keyboard.down(action)
    else if (action === 'left' || action === 'right') await click(action)
    else await press(action)
    await ticks(1)
    const after = await state()
    if (motion) {
      assert.equal(after.state, 'sheathing')
      assert.ok(after.speed > .01)
      await page.keyboard.up(action)
    } else assert.notEqual(after.state, 'sheathing', JSON.stringify({ action, before, after }))
    if (action === 'left') assert.equal(after.stage, config.iai)
    if (action === 'q' || action === 'right') assert.ok(after.guard > 0)
    if (action === 'Shift') assert.ok(after.dodge > 0)
    await ticks(132)
    assert.equal((await state()).seat, before.seat + (motion ? 1 : 0), 'Return latch count must match the input')
    result.interrupts.push([action, before.phase, after.state])
  }

  await reset(); await click('left'); await ticks(1)
  assert.equal((await state()).stage, config.iai)
  const stages = [config.iai, 0, 1, 2], names = ['04-iai','05-first','06-rise','07-heavy']
  result.chain = []
  for (const [idx, expected] of stages.entries()) {
    const sample = await page.evaluate(expected => {
      const { g, step } = travelerReview
      for (let i = 0; i < 100 && !(g.sword.stage === expected && g.sword.phase > .43); i++) step(1)
      return { stage: g.sword.stage, phase: g.sword.phase, active: g.sword.active, trail: g.effects.trails.mesh.visible,
        vertices: g.effects.trails.mesh.geometry.drawRange.count, z: g.physics.pos.z }
    }, expected)
    assert.equal(sample.stage, expected, JSON.stringify(sample))
    assert.ok(sample.active && sample.trail && sample.vertices > 0)
    result.chain.push(sample)
    await frame(names[idx], 'action')
    if (idx < stages.length - 1) await click('left')
  }
  await ticks(90); await page.keyboard.down('q'); await ticks(40)
  assert.equal(await page.evaluate(() => travelerReview.g.sword.guarding), true)
  await frame('08-guard', 'action'); await page.keyboard.up('q')
  await press('Escape')
  await page.locator('[data-action="title"]').click()
  await page.locator('[data-action="practice"]').click()
  await page.waitForFunction(() => travelerReview.g.practice)
  console.log('Checking consecutive parries, held guard and the posture opening')
  result.trial = []
  for (const action of ['q', 'right', 'q']) {
    const before = await page.evaluate(() => {
      const { g, step } = travelerReview
      for (let i=0; i<1200 && !g.trialEnemy.flash; i++) step(1)
      return { flashed: g.trialEnemy.flash, parries: g.parries }
    })
    assert.equal(before.flashed, true)
    if (action === 'q') await press('q')
    else await click('right')
    const contact = await page.evaluate(previous => {
      const { g, step } = travelerReview
      const beforeTip = g.hero.tip.clone()
      for (let i=0; i<120 && g.parries === previous; i++) { beforeTip.copy(g.hero.tip); step(1) }
      return { tipStep: beforeTip.distanceTo(g.hero.tip), parries: g.parries, stop: g.stop, kind: g.contactFeedback.kind, taken: g.taken,
        timing: g.timingText, ...katanaReview.gaps(g.trialEnemy) }
    }, before.parries)
    assert.equal(contact.parries, before.parries + 1)
    assert.equal(contact.kind, 'parry')
    assert.equal(contact.taken, 0)
    result.trial.push(contact)
    await ticks(2)
    contact.held = await page.evaluate(() => { const {g} = travelerReview; return katanaReview.gaps(g.trialEnemy) })
    if (result.trial.length === 1) await frame('09-precise-parry', 'encounter')
  }
  await reset()
  // Stage the first unmodified patrol at an exact distance. All defense, hit and
  // execution transitions below are resolved by the production input and sweep.
  async function encounter() {
    await page.evaluate(() => {
      const { g, step } = travelerReview
      const enemy = g.enemies[0]
      g.physics.reset(enemy.pos.x, enemy.pos.z + 1.88)
      enemy.face = 0
      enemy.wake()
      g.hp = 62
      step(1)
    })
  }
  await encounter()
  await page.keyboard.down('q')
  result.block = await page.evaluate(() => {
    const { g, step } = travelerReview
    for (let i=0; i<980 && g.contactFeedback.kind !== 'guard'; i++) step(1)
    return { kind:g.contactFeedback.kind, parries:g.parries, hp:g.hp, posture:g.defense.posture, stop:g.stop, ...katanaReview.gaps(g.enemies[0]) }
  })
  await page.keyboard.up('q')
  assert.ok(result.block.kind === 'guard' && result.block.hp === 62 && result.block.parries === 0 && result.block.posture > 0)
  await ticks(2)
  result.block.held = await page.evaluate(() => { const {g} = travelerReview; return katanaReview.gaps(g.enemies[0]) })
  await frame('10-guard-contact', 'encounter')
  await reset(); await encounter()
  await page.evaluate(() => {
    const { g, step } = travelerReview
    for (let i=0; i<960 && !g.enemies[0].flash; i++) step(1)
  })
  await press('Tab'); await press('q')
  const opening = await page.evaluate(() => {
    const { g, step } = travelerReview
    for (let i=0; i<120 && !g.finishTarget; i++) step(1)
    return { target:g.finishTarget?.id, lock:g.lock.target?.id }
  })
  assert.ok(opening.target && opening.target === opening.lock)
  await click('left')
  result.finisher = await page.evaluate(() => {
    const { g, step } = travelerReview
    for (let i=0; i<150 && g.contactFeedback.kind !== 'execute'; i++) step(1)
    return { feedback:g.contactFeedback.kind, kills:g.kills, hp:g.hp, reward:g.rewardHealth, stop:g.stop }
  })
  assert.ok(result.finisher.feedback === 'execute' && result.finisher.kills === 1 && result.finisher.hp > 62)
  await ticks(2); await frame('11-execution', 'encounter')
  result.errors = errors
  assert.ok(sheath.guidedTicks >= 30 && sheath.axialError < 1e-4 && sheath.minTipAboveBottom >= 0 &&
    sheath.worstGrip < .055 && sheath.torsoClearance >= 1, JSON.stringify({ ...sheath, curve: undefined }))
  for (const contact of [...result.trial, result.block]) for (const sample of [contact, contact.held])
    assert.ok(sample.defenderGap <= .061 && sample.attackerGap <= .061, 'Steel contact missed the blades: ' + JSON.stringify(sample))
  assert.ok(result.latch.visiblePixels >= 4, 'Mouth glint was occluded in all four measured keyframes: ' + JSON.stringify(result.latch))
  assert.deepEqual(errors, [])
  console.log('Katana acceptance', JSON.stringify({ ...result, sheath: { ...sheath, curve: undefined } }))
} finally {
  await writeFile(join(dir,'flight.json'), JSON.stringify(result, null, 2))
  await browser.close()
  await middleware?.close()
}
