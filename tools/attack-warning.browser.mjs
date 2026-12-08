import assert from 'node:assert/strict'
import { launch, url } from './browser.mjs'

const { browser, page } = await launch(process.env.CI ? { width: 800, height: 500 } : undefined)
page.setDefaultTimeout(45_000)

const waitForStage = (stage) =>
  page.waitForFunction((value) => window.warningCheck.hold === value, stage)
const resume = () => page.evaluate(() => (window.warningCheck.hold = ''))

async function capture(stage) {
  await waitForStage(stage)
  await page.waitForFunction(() => window.warningCheck.point !== null)
  const clip = await page.evaluate(() => {
    const { x, y } = window.warningCheck.point
    return { x: Math.round(x) - 40, y: Math.round(y) - 40, width: 80, height: 80 }
  })
  await page.screenshot({ path: 'QA/attack-warning-' + stage + '.png' })
  const withCue = await page.screenshot({ clip })
  await page.evaluate(() => (window.warningCheck.marker.visible = false))
  const withoutCue = await page.screenshot({ clip })
  const changed = await page.evaluate(async ([withCue, withoutCue]) => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 80
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    async function pixels(encoded) {
      const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))
      const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
      ctx.drawImage(image, 0, 0)
      image.close()
      return ctx.getImageData(0, 0, 80, 80).data
    }
    const shown = await pixels(withCue)
    const hidden = await pixels(withoutCue)
    let count = 0
    for (let i = 0; i < shown.length; i += 4) {
      const difference = Math.max(
        Math.abs(shown[i] - hidden[i]),
        Math.abs(shown[i + 1] - hidden[i + 1]),
        Math.abs(shown[i + 2] - hidden[i + 2]),
      )
      if (difference >= 38) count++
    }
    return count
  }, [withCue.toString('base64'), withoutCue.toString('base64')])
  assert.ok(changed >= 25, stage + ' must be visible over the rendered meadow: ' + changed)
  return changed
}

try {
  await page.goto(url)
  const practice = page.getByRole('button', { name: /防反试炼/ })
  await practice.waitFor()
  await page.evaluate(async () => {
    const { Run } = await import('/src/game/run.ts')
    const tick = Run.prototype.tick
    const check = window.warningCheck = {
      next: 'charge', hold: '', chargeAt: null, flashAt: null, point: null,
    }
    function hold(stage, next) {
      check.hold = stage
      check.next = next
    }
    function inspect(marker) {
      check.marker = marker
      check.point = null
      marker.onAfterRender = (_, __, camera) => {
        const p = marker.position.clone().project(camera)
        check.point = { x: (1 + p.x) * innerWidth / 2, y: (1 - p.y) * innerHeight / 2 }
      }
    }

    Run.prototype.tick = function (dt) {
      if (check.hold) return
      tick.call(this, dt)
      if (!this.practice || this.mode !== 'play') return
      const enemy = this.enemies[0]
      const marker = enemy && this.scene.getObjectByName('attack-warning-' + enemy.id)
      const artwork = marker?.visible && marker.material.map.name
      if (check.next === 'charge' && artwork === 'Attack preparation') {
        check.chargeAt ??= this.elapsed
        if (this.elapsed - check.chargeAt >= 0.07) {
          inspect(marker)
          hold('charge', 'flash')
        }
      } else if (check.next === 'flash' && enemy?.flash && artwork === 'Attack flash') {
        check.flashAt = this.elapsed
        inspect(marker)
        hold('flash', 'press')
      } else if (check.next === 'press' && this.elapsed >= check.flashAt + 0.075) {
        hold('press', 'parry')
      } else if (check.next === 'parry' && this.parries > 0) {
        check.parryAt = this.elapsed
        check.hp = this.hp
        check.cueDismissed = !marker?.visible
        hold('parry', 'done')
      }
    }
  })
  await practice.click()
  const chargePixels = await capture('charge')
  await resume()
  const flashPixels = await capture('flash')
  await resume()
  await waitForStage('press')
  await page.keyboard.press('q')
  await resume()
  await waitForStage('parry')
  await page.getByText('精准防反', { exact: true }).waitFor()
  await page.screenshot({ path: 'QA/attack-warning-parry.png' })
  const { chargeAt, flashAt, parryAt, hp, cueDismissed } = await page.evaluate(() => {
    const { chargeAt, flashAt, parryAt, hp, cueDismissed } = window.warningCheck
    return { chargeAt, flashAt, parryAt, hp, cueDismissed }
  })
  const leadMs = Math.round((flashAt - chargeAt) * 1000)
  assert.ok(leadMs >= 270 && leadMs <= 290, 'Unexpected windup cue lead: ' + leadMs)
  assert.equal(hp, 100)
  assert.equal(cueDismissed, true)
  console.log(JSON.stringify({
    leadMs, flashToParryMs: Math.round((parryAt - flashAt) * 1000),
    chargePixels, flashPixels, hp, cueDismissed,
  }))
} finally {
  await browser.close()
}
