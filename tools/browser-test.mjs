import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import { launch, url } from './browser.mjs'

const { browser, page } = await launch(process.env.CI ? {width:480,height:270}:undefined)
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
    ['mechanics', 'V02-combat'],
    ['systems', 'V02-systems'],
  ]) {
    const test = await scenario(mode, receipt)
    assert.equal(
      test.passed,
      test.total,
      JSON.stringify(test.cases.filter((c) => !c.pass)),
    )
  }
  const run = await scenario('acceptance', 'V02-journey')
  assert.equal(run.result, 'won')
  assert.equal(new Set(run.uniqueKills).size, run.spawned)
  assert.equal(run.visited.length, 6)
  assert.equal(run.claimed.length, 4)
  assert.ok(run.parries > 0 && run.counters > 0 && run.cuts.length > 0)
  assert.ok(run.cuts.every((c) => c.caps > 0 && c.shapes.every((n) => n > 0)))
  console.log(
    'Field complete.',
    run.uniqueKills.length,
    'foes,',
    run.cuts.length,
    'physical cuts.',
  )
} finally {
  await browser.close()
}
