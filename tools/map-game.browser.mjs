import assert from 'node:assert/strict'
import { preview } from 'vite'
import { launch } from './browser.mjs'

const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
const base = 'http://127.0.0.1:' + server.httpServer.address().port
const profile = {
  'windtrace.save.v1': 'sentinel save',
  'windtrace.introSeen.v1': '1',
  'windtrace.preferences.v1': JSON.stringify({ lookMode: 'pointerLock' }),
}

async function inspect(id, name) {
  const software = process.env.WINDTRACE_SOFTWARE_GPU === '1'
  const { browser, page } = await launch(software ? { width: 480, height: 270 } : { width: 640, height: 360 })
  const requests = new Set(), errors = []
  page.setDefaultTimeout(software ? 180000 : 90000)
  page.on('request', request => requests.add(new URL(request.url()).pathname))
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error' || /shader error|INVALID_(VALUE|OPERATION|ENUM)/i.test(message.text()))
      errors.push(message.text())
  })
  const action = key => page.locator('[data-action="' + key + '"]')
  const click = async key => {
    const button = action(key)
    await button.waitFor()
    await button.evaluate(element => element.click())
  }
  try {
    if (!id) {
      await page.goto(base, { waitUntil: 'domcontentloaded' })
      await action('start').waitFor()
      await page.waitForTimeout(1550)
      assert.ok(![...requests].some(path => /map-lab-assets|map-game|map-preview/.test(path)))
      assert.deepEqual(errors, [])
      return
    }
    await page.addInitScript(values => {
      for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value)
    }, profile)
    await page.goto(base + '/?__map_lab=' + id + '&runtime=game', { waitUntil: 'commit' })
    await page.waitForURL('**/map-game.html?__map_lab=' + id)
    await click('start')
    await page.locator('#hud').waitFor({ state: 'visible' })
    await page.getByText(name, { exact: true }).first().waitFor({ state: 'visible' })
    console.log(id + ' entered with main HUD')
    assert.ok([...requests].some(path => new RegExp('/' + id + '-[^/]+\\.js$').test(path)))
    const other = ['shrine', 'desert', 'snow'].filter(other => other !== id).join('|')
    assert.ok(![...requests].some(path => new RegExp('/(?:' + other + ')-[^/]+\\.js$').test(path)))
    assert.equal(await page.getByText('探索测试', { exact: true }).count(), 1)
    await page.locator('body').dispatchEvent('keydown', { code: 'F3', key: 'F3', bubbles: true })
    await page.locator('#debug').waitFor({ state: 'visible' })
    await page.keyboard.press('KeyR')
    await page.waitForFunction(() => document.getElementById('debug').textContent.includes('drawn'))
    await page.locator('#game').dispatchEvent('pointerdown', { button: 0 })
    await page.locator('#game').dispatchEvent('pointerup', { button: 0 })
    await page.waitForFunction(() => /刀段 [1-3]/.test(document.getElementById('debug').textContent))
    await page.keyboard.press('Space')
    await page.keyboard.press('Escape')
    await click('settings')
    await page.locator('[data-tab=story]').evaluate(element => element.click())
    assert.equal(await action('clear-save').count(), 0)
    await click('save-settings')
    await click('title')
    assert.equal(await action('continue').count(), 0)
    assert.deepEqual(await page.evaluate(keys => Object.fromEntries(keys.map(key => [key, localStorage.getItem(key)])), Object.keys(profile)), profile)
    assert.equal(await page.locator('#game').evaluate(canvas => canvas.getContext('webgl2').getError()), 0)
    assert.deepEqual(errors, [])
    console.log(JSON.stringify({ id, scene: name, checkpointsUntouched: true }))
  } catch (error) {
    console.error(JSON.stringify({ id, errors, page: await page.locator('body').innerText({ timeout: 3000 }).catch(() => '') }))
    throw error
  } finally {
    await browser.close()
  }
}

try {
  await inspect()
  for (const [id, name] of [['shrine', '暮影千鸟居'], ['desert', '圣沙古道'], ['snow', '苍雪古脊']])
    await inspect(id, name)
} finally {
  await new Promise(resolve => server.httpServer.close(resolve))
}
