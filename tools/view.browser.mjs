import assert from 'node:assert/strict'
import { launch, url } from './browser.mjs'

const { browser, page } = await launch({ width: 960, height: 600 })
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
page.on('console', (message) => {
  if (message.type() === 'error' || /INVALID_(VALUE|OPERATION|ENUM)|shader error/i.test(message.text()))
    errors.push(message.text())
})
// Run the same canvas controls in a browser that cannot lock the pointer.
await page.addInitScript(() => {
  Object.defineProperty(HTMLCanvasElement.prototype, 'requestPointerLock', { value: undefined })
})

try {
  await page.goto(`${url}/?qa=traveler`)
  await page.waitForFunction(() => !!window.travelerReview)
  await page.evaluate(() => window.travelerReview.g.start(77331, true))
  const input = () => page.evaluate(() => {
    const { input } = window.travelerReview.g
    return { yaw: input.yaw, pitch: input.pitch, guard: input.guard, held: input.guardHeld, dodge: input.dodge, active: input.active, locked: input.locked }
  })
  const start = await input()
  assert.equal(start.locked, false)
  await page.mouse.move(550, 300)
  assert.deepEqual(await input(), start)
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(624, 325)
  await page.mouse.up({ button: 'middle' })
  const drag = await input()
  assert.notEqual(drag.yaw, start.yaw)
  assert.notEqual(drag.pitch, start.pitch)
  await page.mouse.move(700, 300)
  assert.deepEqual(await input(), drag)

  await page.keyboard.down('q')
  assert.equal((await input()).guard, 1)
  await page.evaluate(() => (window.travelerReview.g.input.guard = 0))
  await page.mouse.down({ button: 'right' })
  assert.equal((await input()).guard, 0)
  await page.keyboard.up('q')
  assert.equal((await input()).held, true)
  await page.mouse.up({ button: 'right' })
  assert.equal((await input()).held, false)

  await page.mouse.down({ button: 'left' })
  await page.mouse.down({ button: 'right' })
  assert.equal((await input()).guard, 1)
  assert.equal((await input()).held, true)
  await page.mouse.up({ button: 'right' })
  await page.mouse.up({ button: 'left' })
  await page.keyboard.down('ShiftLeft')
  assert.equal((await input()).dodge, 1)
  await page.evaluate(() => (window.travelerReview.g.input.dodge = 0))
  await page.keyboard.down('ShiftRight')
  assert.equal((await input()).dodge, 0)
  await page.keyboard.up('ShiftRight')
  await page.keyboard.up('ShiftLeft')
  await page.keyboard.down('q')
  await page.keyboard.press('Escape')
  assert.deepEqual(
    { ...(await input()), yaw: 0, pitch: 0 },
    { yaw: 0, pitch: 0, guard: 0, held: false, dodge: 0, active: false, locked: false },
  )
  await page.keyboard.up('q')

  const litCover = await page.evaluate(async () => {
    const { EnemyVisibility } = await import('/src/render/enemy-visibility.ts')
    const { g, film } = window.travelerReview
    g.start(77331, true)
    const enemy = g.enemies[0],
      player = g.physics.pos,
      view = player.clone()
    enemy.rig.root.position.copy(player)
    enemy.rig.root.position.z += 2.4
    g.hero.batch.sync()
    enemy.rig.batch.sync()
    view.y += 1.82
    view.z += 5.5
    const visibility = new EnemyVisibility()
    visibility.apply([enemy], view, player, 0, 0.25, (actor) => actor.rig.batch.display)
    try {
      const scene = g.scene.parent
      const camera = scene.children.find((object) => object.isPerspectiveCamera)
      camera.position.copy(view)
      camera.lookAt(player.x, player.y + 1.28, player.z)
      film.render(scene, camera, 0, 0, 0)
      const gl = film.renderer.getContext()
      return enemy.rig.batch.display.children.some((mesh) => mesh.material.alphaHash) && gl.getError() === gl.NO_ERROR
    } finally {
      visibility.restore()
    }
  })
  assert.equal(litCover, true)

  await page.goto(url)
  await page.getByRole('button', { name: '防反试炼' }).click()
  await page.locator('.enemy-meter:not([hidden])').first().waitFor()
  await page.keyboard.press('v')
  await page.getByText('切至第三人称', { exact: false }).waitFor()
  await page.keyboard.press('v')
  await page.getByText('切至第一人称', { exact: false }).waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('heading', { name: '风声暂歇' }).waitFor()
  assert.deepEqual(errors, [])
  console.log('Input fallback, hold/chord guard, Shift, pause, occlusion shader, enemy HP and both camera modes passed.')
} finally {
  await browser.close()
}
