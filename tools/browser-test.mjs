import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import { launch, url } from './browser.mjs'
// A visible browser may instead open the same URL when the environment provides its own browser host.
const start = Date.now(),
  { browser, page } = await launch()
try {
  await page.goto(url + '/?qa=acceptance')
  const deadline = Date.now() + 150000
  let report
  while (Date.now() < deadline) {
    try {
      if ((await stat('QA/P6-mechanics.json')).mtimeMs >= start) {
        report = JSON.parse(await readFile('QA/P6-mechanics.json', 'utf8'))
        break
      }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  assert.ok(
    report,
    'The browser did not finish. Confirm Vite is running at ' + url,
  )
  assert.equal(
    report.passed,
    report.total,
    JSON.stringify(report.cases.filter((c) => !c.pass)),
  )
  const challenge = JSON.parse(await readFile('QA/P4-challenge.json', 'utf8')),
    death = JSON.parse(await readFile('QA/P4-death-retry.json', 'utf8'))
  assert.equal(challenge.result, 'won')
  assert.equal(challenge.enemies.length, 4)
  assert.equal(challenge.rewards.length, 3)
  assert.ok(challenge.parries > 0 && challenge.counters > 0)
  assert.equal(death.before.hp, 0)
  assert.equal(death.after.hp, 100)
  console.log('Browser acceptance passed', challenge.performance)
} finally {
  await browser.close()
}
