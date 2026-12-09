import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { launch } from './browser.mjs'
import { mountReview } from './traveler-qa-vite.mjs'

const dir = process.env.WINDTRACE_CASE_DIR || '.runtime/traveler-poses'
const origin = 'http://127.0.0.1:4194'
await mkdir(dir, { recursive: true })
const { browser, page } = await launch({ width: 960, height: 640 })
const vite = await mountReview(page, origin)
const report = { views: ['front', 'left', 'back', 'right', 'rear45'], poses: {}, consoleErrors: [], travelerGlbRequests: [], modelAndTextureRequests: [] }
page.setDefaultTimeout(100000)
page.on('pageerror', error => report.consoleErrors.push(error.message))
page.on('request', request => {
  const path = new URL(request.url()).pathname
  if (/\.(png|glb)$/i.test(path)) report.modelAndTextureRequests.push(path)
  if (/traveler\.glb/i.test(path)) report.travelerGlbRequests.push(path)
})
page.on('console', message => {
  if (message.type() === 'error' || /shader error|INVALID_(VALUE|OPERATION|ENUM)/i.test(message.text()))
    report.consoleErrors.push(message.text())
})
await page.addInitScript(() => {
  localStorage.setItem('windtrace.introSeen.v1', '1')
  localStorage.setItem('windtrace.preferences.v1', JSON.stringify({
    quality: 1, resolutionScale: 1, autoOpening: false, muted: true, lookMode: 'drag',
  }))
})

const state = () => page.evaluate(() => inspection.state())
const step = n => page.evaluate(n => travelerReview.step(n), n)
const reset = (practice = false) => page.evaluate(practice => {
  travelerReview.g.start(817, practice)
  travelerReview.step(8)
}, practice)
const attack = () => page.mouse.click(480, 320)
const press = key => page.keyboard.press(key)
const image = (name, data) => writeFile(dir + '/' + name + '.jpg', Buffer.from(data, 'base64'))

async function practiceParry() {
  await reset(true)
  const cue = await page.evaluate(() => {
    const {g,step} = travelerReview
    for (let i=0; i<1440; i++) {
      step(1)
      if (g.enemies[0]?.flash) return true
    }
    return false
  })
  assert.ok(cue, 'the practice opponent must telegraph a real strike')
  await press('q')
  const hit = await page.evaluate(() => {
    const {g,step} = travelerReview
    for (let i=0; i<38 && !g.parries; i++) step(1)
    return g.parries
  })
  assert.equal(hit, 1)
}

async function capture(name, fieldView) {
  const sample = await state()
  assert.equal(sample.weapon, 'katana')
  if (sample.grounded) assert.ok(sample.heelClearance >= .20, name + ' saya heel ' + sample.heelClearance)
  if (sample.gripWeight >= .995) assert.ok(sample.gripGap < .012, name + ' offhand gap ' + sample.gripGap)
  const { stats, glError, clearance, palette, image: sheet } = await page.evaluate(idle => inspection.turntable(idle), name === 'idle')
  if (palette) {
    report.idlePalette = palette
    assert.ok(palette.front.ivoryFraction > .18 && palette.back.ivoryFraction > .35, JSON.stringify(palette))
    assert.ok(palette.front.crimsonFraction > .015 && palette.back.crimsonFraction > .015, JSON.stringify(palette))
    assert.ok(palette.front.faceAmberPixels > 5, JSON.stringify(palette))
  }
  report.poses[name] = { ...sample, views: stats, clearance }
  console.log(name, JSON.stringify(sample))
  await image(name, sheet)
  assert.equal(glError, 0)
  assert.ok(clearance.finite && Math.min(clearance.body, clearance.sheath, clearance.scarf) >= -1e-5,
    JSON.stringify(clearance))
  assert.ok(clearance.freeBody >= .010 && clearance.freeScarf >= .010, JSON.stringify(clearance))
  assert.ok(clearance.overlaps > 0)
  for (const view of stats) {
    assert.ok(view.draws > 0 && view.draws <= 4, JSON.stringify(view))
    assert.ok(view.triangles <= 18000, JSON.stringify(view))
  }
  const fieldViews = Array.isArray(fieldView) ? fieldView : fieldView ? [fieldView] : []
  for (const [index, view] of fieldViews.entries()) {
    const field = await page.evaluate(key => inspection.field(key), view)
    assert.equal(field.glError, 0)
    await image(index === 0 ? name + '-field' : name + '-' + view, field.image)
  }
  return sample
}

try {
  await page.goto(origin + '/?qa=traveler', { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => window.travelerReview || document.getElementById('loading')?.dataset.state === 'failed',
    null, { timeout: 180000 })
  assert.ok(await page.evaluate(() => !!window.travelerReview), report.consoleErrors.join('\n'))
  await page.locator('[data-action="continue"],[data-action="start"]').first().evaluate(button => button.click())
  await page.evaluate(async () => {
    const { openTravelerTurntable } = await import('/tools/traveler-qa-poses.mjs')
    travelerReview.g.input.setControls('drag', 'keyboard')
    window.inspection = openTravelerTurntable(travelerReview)
  })

  await reset()
  await step(55)
  await capture('idle', ['front', 'portrait', 'rearIdle'])
  await page.keyboard.down('w')
  await step(5)
  const walk = await capture('walk')
  await step(62)
  const run = await capture('run', 'rear')
  assert.ok(walk.speed > 0 && walk.speed < run.speed)
  assert.ok(run.speed >= 9)
  await page.keyboard.up('w')
  await page.keyboard.down('a')
  await step(14)
  const turn = await capture('turn')
  const delta = turn.heading - run.heading
  assert.ok(Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta))) > .5)
  await press('Shift')
  await step(23)
  assert.equal((await capture('windstep')).pose, 'dodge')
  await page.keyboard.up('a')

  await reset()
  await press('Space')
  await step(15)
  const jump = await capture('jump')
  assert.ok(!jump.grounded && jump.verticalVelocity > 0)
  const landed = await page.evaluate(() => {
    for (let i = 0; i < 210; i++) {
      travelerReview.step(1)
      if (travelerReview.g.physics.grounded) return true
    }
    return false
  })
  assert.ok(landed)
  assert.ok((await capture('landing')).grounded)

  await reset()
  await press('r')
  await step(12)
  assert.equal((await capture('draw')).carry, 'drawing')
  await step(45)
  await page.keyboard.down('q')
  await step(19)
  assert.equal((await capture('guard')).pose, 'guard')
  await page.keyboard.up('q')

  // Exercise the same carry/guard tracks while the lower-body gait keeps cycling.
  await reset()
  await page.keyboard.down('w')
  await step(19)
  await press('r')
  await step(12)
  const walkingDraw = await capture('moving-draw')
  assert.equal(walkingDraw.carry, 'drawing')
  await step(42)
  await page.keyboard.down('q')
  await step(26)
  const walkingGuard = await capture('moving-guard')
  assert.equal(walkingGuard.pose, 'guard')
  assert.equal(walkingGuard.carry, 'drawn')
  await step(10)
  assert.ok(Math.abs((await state()).leadingLeg - walkingGuard.leadingLeg) > .01,
    'the lower body must continue its gait while the guard track holds the upper body')
  await page.keyboard.up('q')
  await step(18)
  await press('r')
  await step(42)
  const walkingSheath = await capture('moving-sheath')
  assert.equal(walkingSheath.carry, 'sheathing')
  assert.ok([walkingDraw, walkingGuard, walkingSheath].every(frame => frame.speed > 1))
  await page.keyboard.up('w')

  await reset()
  await press('r')
  await step(44)
  await press('r')
  await step(42)
  assert.equal((await capture('sheath')).carry, 'sheathing')
  await step(85)
  assert.equal((await state()).carry, 'sheathed')

  await reset()
  await attack()
  await step(18)
  const iai = await capture('iai', 'side')
  const iaiStage = await page.evaluate(async () => (await import('/src/core/config.ts')).IAI_STAGE)
  assert.equal(iai.move, iaiStage)

  await reset()
  await press('Space')
  await step(16)
  await attack()
  await step(13)
  const airIai = await capture('air-iai')
  const airStage = await page.evaluate(async () => (await import('/src/core/config.ts')).AIR_IAI_STAGE)
  assert.equal(airIai.move, airStage)
  assert.equal(airIai.grounded, false)

  await reset()
  await press('r')
  await step(44)
  await attack()
  const visited = new Set(), queued = new Set()
  for (let i = 0; i < 120 && visited.size < 3; i++) {
    await step(2)
    const { swordStage: stage, swordPhase: phase } = await state()
    if (stage < 0 || stage > 2) continue
    if (phase >= .34 && !visited.has(stage)) {
      await capture('cut' + (stage + 1))
      visited.add(stage)
    }
    if (phase >= .46 && stage < 2 && !queued.has(stage)) {
      await attack()
      queued.add(stage)
    }
  }
  assert.deepEqual([...visited], [0, 1, 2])

  await reset()
  await press('r')
  await step(54)
  await page.mouse.down()
  const charged = await page.evaluate(() => {
    const {g, step} = travelerReview
    for (let i=0; i<200; i++) {
      step(1)
      if (g.hero.traveler.animator.actionId === 'charged' && g.sword.phase >= .34) return true
    }
    return false
  })
  await page.mouse.up()
  assert.ok(charged, 'holding the attack button must play the charged clip')
  await capture('charged')

  await reset(true)
  const hit = await page.evaluate(() => {
    const {g, step} = travelerReview
    for (let i=0; i<1440; i++) {
      step(1)
      if (g.taken && g.hero.lastPose === 'stagger') { step(3); return true }
    }
    return false
  })
  assert.ok(hit, 'an unguarded practice blow must exercise the recoil and its grounded sheath')
  assert.equal((await capture('stagger','side')).pose, 'stagger')

  await practiceParry()
  const deflection = await page.evaluate(() => {
    const {g, step} = travelerReview
    for (let i=0; i<90; i++) {
      step(1)
      if (g.hero.traveler.animator.actionId === 'parry' && g.hero.motion.deflectionAge >= .035) return true
    }
    return false
  })
  assert.ok(deflection, 'show the authored deflection after contact hitstop releases')
  assert.ok((await capture('parry', 'front')).parries > 0)
  await attack()
  const riposte = await page.evaluate(() => {
    const {g, step} = travelerReview
    for (let i=0; i<160; i++) {
      step(1)
      if (['counter','execution'].includes(g.hero.traveler.animator.actionId) && g.sword.phase >= .24) return true
    }
    return false
  })
  assert.ok(riposte, 'a confirmed parry must unlock its follow-up animation')
  await capture('riposte')

  // In a separate real deflection, let the offhand relax across the inner
  // lapel. The guard and riposte keyframes alone miss this brief crossing.
  await practiceParry()
  report.parryRecovery = await page.evaluate(() => {
    const {g,step} = travelerReview, samples = []
    for (let i=0; i<100; i++) {
      step(1)
      const age = g.hero.motion.deflectionAge
      if (age < .18) continue
      if (age > .27) break
      const {body, scarf, sheath} = inspection.clearance()
      const {gripWeight,gripGap} = inspection.state()
      samples.push({age, body, scarf, sheath, gripWeight, gripGap})
    }
    return samples
  })
  assert.ok(report.parryRecovery.length >= 10, 'sample guard recovery on consecutive simulation ticks')
  for (const frame of report.parryRecovery) {
    assert.ok(Math.min(frame.body, frame.scarf, frame.sheath) >= -1e-5, JSON.stringify(frame))
    if (frame.gripWeight >= .995) assert.ok(frame.gripGap < .012, JSON.stringify(frame))
  }
  await reset()
  report.blink = await page.evaluate(() => {
    const {g,step} = travelerReview, eyes = g.hero.nodes.Eyes
    for (let i = 0; i < 1450; i++) {
      step(1)
      if (eyes.scale.y >= .06) continue
      const closed = { openness:eyes.scale.y, amberPixels:inspection.turntable(true).palette.front.faceAmberPixels }
      step(18)
      const open = { openness:eyes.scale.y, amberPixels:inspection.turntable(true).palette.front.faceAmberPixels }
      return { closed, open }
    }
    return null
  })
  assert.ok(report.blink && report.blink.open.openness > .9 &&
    report.blink.open.amberPixels > report.blink.closed.amberPixels + 3, JSON.stringify(report.blink))
  await page.evaluate(() => inspection.dispose())
  assert.ok(Object.values(report.poses).some(frame => frame.gripWeight >= .995), 'a fully constrained two-handed grip must be exercised')
  assert.deepEqual(report.consoleErrors, [])
  assert.deepEqual(report.travelerGlbRequests, [])
  assert.deepEqual(report.modelAndTextureRequests, [])
  report.passed = true
} finally {
  await writeFile(dir + '/report.json', JSON.stringify(report, null, 2))
  await browser.close()
  await vite.close()
}
