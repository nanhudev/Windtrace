import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { launch } from './browser.mjs'
import { mountReview } from './traveler-qa-vite.mjs'

const dir = process.env.WINDTRACE_CASE_DIR || '.runtime/traveler-poses'
const origin = 'http://127.0.0.1:4194'
await mkdir(dir, { recursive: true })
const { browser, page } = await launch({ width: 960, height: 640 })
const vite = await mountReview(page, origin)
const report = { views: ['front', 'left', 'back', 'right', 'rear45'], poses: {}, consoleErrors: [], travelerGlbRequests: [] }
page.setDefaultTimeout(100000)
page.on('pageerror', error => report.consoleErrors.push(error.message))
page.on('request', request => {
  if (/traveler\.glb/i.test(request.url())) report.travelerGlbRequests.push(request.url())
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

async function capture(name, fieldView) {
  const sample = await state()
  const { stats, glError, clearance, image: sheet } = await page.evaluate(() => inspection.turntable())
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
  if (fieldView) {
    const field = await page.evaluate(key => inspection.field(key), fieldView)
    assert.equal(field.glError, 0)
    await image(name + '-field', field.image)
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
  await capture('idle', 'front')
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

  await reset(true)
  const cue = await page.evaluate(() => {
    for (let i = 0; i < 1440; i++) {
      travelerReview.step(1)
      if (travelerReview.g.enemies[0]?.flash) return true
    }
    return false
  })
  assert.ok(cue)
  await press('q')
  await page.evaluate(() => {
    for (let i = 0; i < 38 && travelerReview.g.parries === 0; i++) travelerReview.step(1)
  })
  assert.ok((await capture('parry')).parries > 0)
  await page.evaluate(() => inspection.dispose())
  assert.deepEqual(report.consoleErrors, [])
  assert.deepEqual(report.travelerGlbRequests, [])
  report.passed = true
} finally {
  await writeFile(dir + '/report.json', JSON.stringify(report, null, 2))
  await browser.close()
  await vite.close()
}
