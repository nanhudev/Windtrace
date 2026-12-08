import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import { launch, url } from './browser.mjs'

const { browser, page } = await launch(process.env.CI ? {width:480,height:270}:undefined)
const errors = []
page.on('pageerror', error => errors.push(error.message))
page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
async function scenario(mode, receipt) {
  const start = Date.now(),
    path = 'QA/' + receipt + '.json'
  await page.goto(url + '/?qa=' + mode + (process.env.CI ? '&fast=1' : ''))
  while (Date.now() - start < 225000) {
    const saved = await stat(path).catch(() => null)
    if (saved && saved.mtimeMs >= start)
      return JSON.parse(await readFile(path, 'utf8'))
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error(
    'No fresh ' +
      receipt +
      ' from ' +
      url +
      '. Use the Vite development server.',
  )
}
try {
  for (const [mode, receipt] of [
    ['mechanics', 'V03-combat'],
    ['systems', 'V03-systems'],
    ['techniques', 'V03-techniques'],
    ['wind-arts', 'V03-wind-arts'],
  ]) {
    const test = await scenario(mode, receipt)
    assert.equal(
      test.passed,
      test.total,
      JSON.stringify(test.cases.filter((c) => !c.pass)),
    )
  }
  const run = await scenario('acceptance', 'V03-journey')
  assert.equal(run.result, 'won')
  assert.equal(new Set(run.uniqueKills).size, run.spawned)
  assert.equal(run.visited.length, 6)
  assert.equal(run.level, 6)
  assert.deepEqual(run.kills.slice(0, 2).map(({ id }) => id).sort(), [1, 2])
  assert.equal(run.insights[0]?.level, 2)
  assert.equal(run.insights[0]?.cards, 3)
  assert.ok(run.insights[0].time <= 45)
  assert.ok(run.parries > 0 && run.counters > 0 && run.cuts.length > 0)
  assert.ok(run.cuts.every((c) => c.caps > 0 && c.shapes.every((n) => n > 0)))
  const motion = await scenario('motion', 'V021-motion-after')
  assert.ok(motion.frames.length > 3 && motion.inputs > 0)
  const performance = await scenario('benchmark', 'V03-performance')
  assert.ok(performance.performance.frames > 0, 'Benchmark must record rendered frames')
  assert.deepEqual(errors, [])
  console.log(
    'Field complete.',
    run.uniqueKills.length,
    'foes,',
    run.cuts.length,
    'physical cuts. First choice after', run.insights[0].time.toFixed(1), 's of play.',
  )
} finally {
  await browser.close()
}
