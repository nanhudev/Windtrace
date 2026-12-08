import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { launch } from './browser.mjs'

const target = new URL(process.argv[2])
const width = Number(process.env.WINDTRACE_QA_WIDTH || 800)
const height = Number(process.env.WINDTRACE_QA_HEIGHT || 500)
const output = 'QA/pages-traveler'
await mkdir(output, { recursive: true })

// Pages can briefly serve the previous deployment after the publish job returns.
const deadline = Date.now() + 75_000
while (true) {
  const response = await fetch(target, { cache: 'no-store' }).catch(() => null)
  const html = response?.ok ? await response.text() : ''
  if (html.includes('id="game"') && html.includes('type="module"')) break
  assert.ok(Date.now() < deadline, 'The fixed game document did not become available at ' + target)
  await delay(1500)
}

const { browser, page } = await launch({ width: 800, height: 500 })
const errors = [], failed = [], assets = new Set()
page.on('pageerror', error => errors.push(error.message))
page.on('console', message => {
  if (message.type() === 'error') errors.push(message.text())
})
page.on('response', response => {
  const resource = new URL(response.url())
  if (resource.origin !== target.origin) return
  if (response.status() >= 400) failed.push([response.status(), resource.pathname])
  if (resource.pathname.endsWith('.glb')) assets.add(resource.pathname)
})
const state = async pattern => {
  const found = await page.waitForFunction(source => {
    const text = document.querySelector('#debug').innerText
    return new RegExp(source).test(text) && text
  }, pattern.source, { polling: 'raf', timeout: 105_000 })
  const snapshot = await found.jsonValue()
  await found.dispose()
  return snapshot
}

try {
  await page.goto(target.href)
  await page.locator('#loading').waitFor({ state: 'hidden', timeout: 90_000 })
  assert.match(await page.locator('.version').innerText(), /0\.3\.0/)
  await page.locator('[data-action="start"]').click()
  await page.keyboard.press('F3')
  await state(/\bsheathed\b/)
  await page.keyboard.down('s')
  await delay(1500)
  await page.locator('#game').click()
  const drawn = await state(/\b(drawing|drawn)\b/)
  const returnDuringRun = await state(/\bsheathed\b/)
  await page.keyboard.up('s')
  await page.keyboard.press('q')
  const guard = await state(/防反 [1-9]\d* \/ 210 ms/)
  await page.keyboard.press('F3')

  await page.setViewportSize({ width, height })
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))

  // Observe the real render cadence while normal mouse and keyboard input remains active.
  const sample = page.evaluate(() => new Promise(resolve => {
    const times = []
    let start, last
    function frame(t) {
      if (start === undefined) start = t
      if (last !== undefined) times.push(t - last)
      last = t
      if (t - start < 25_000) { requestAnimationFrame(frame); return }
      const sorted = times.slice().sort((a, b) => a - b)
      const percentile = p => sorted[Math.floor((sorted.length - 1) * p)]
      const gl = document.getElementById('game').getContext('webgl2')
      const ext = gl.getExtension('WEBGL_debug_renderer_info')
      resolve({
        seconds: (t - start) / 1000, frames: times.length, fps: 1000 * times.length / (t - start),
        p50ms: percentile(.5), p95ms: percentile(.95), p99ms: percentile(.99),
        framesOver33ms: times.filter(n => n > 1000 / 30).length,
        buffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
        renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      })
    }
    requestAnimationFrame(frame)
  }))
  async function play() {
    for (let i = 0; i < 5; i++) {
      const key = i % 2 ? 'a' : 'd'
      await page.keyboard.down(key)
      await page.keyboard.press('Space')
      await delay(470)
      await page.keyboard.up(key)
      for (let j = 0; j < 3; j++) {
        await page.mouse.click(Math.round(width / 2), Math.round(height / 2))
        await delay(240)
      }
      await page.keyboard.press('q')
      await delay(640)
    }
  }
  const [render] = await Promise.all([sample, play()])
  await page.screenshot({ path: output + '/grassland.jpg', type: 'jpeg', quality: 88 })
  const result = {
    url: target.href, chromium: browser.version(), viewport: [width, height], render, errors, failed,
    active: drawn.split('\n')[2], runningReturn: returnDuringRun.split('\n')[2],
    guard: guard.split('\n')[3], assets: [...assets].sort(),
  }
  await writeFile(output + '/playthrough.json', JSON.stringify(result, null, 2))
  console.log(JSON.stringify(result))
  assert.deepEqual(errors, [])
  assert.deepEqual(failed, [])
  assert.equal(assets.size, 5, 'The five original actor models must load')
  for (const path of assets) assert.ok(path.startsWith(target.pathname), path)
} catch (error) {
  const loading = await page.locator('#loading').textContent({ timeout: 3500 }).catch(() => '')
  console.error('Public playthrough failed', JSON.stringify({ loading, errors, failed, assets: [...assets] }))
  throw error
} finally {
  await browser.close()
}
