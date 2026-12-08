import { spawnSync } from 'node:child_process'
import { launch } from './browser.mjs'
const url = 'https://nanhudev.github.io/Windtrace/v0.3.0/'
for (const mode of ['default', 'metal', 'swiftshader']) {
  if (mode === 'default') delete process.env.WINDTRACE_QA_ANGLE
  else process.env.WINDTRACE_QA_ANGLE = mode
  const { browser, page } = await launch({ width: 640, height: 400 })
  let loaded = false
  try {
    page.on('console', m => { if (['error','warning'].includes(m.type())) console.log('Browser', mode, m.text().slice(0,500)) })
    page.on('response', r => { if (r.status()>=400) console.log('HTTP', r.status(), r.url()) })
    const gpu = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2')
      if (!gl) return 'No WebGL 2 context'
      const ext=gl.getExtension('WEBGL_debug_renderer_info')
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
    })
    console.log('ANGLE mode and GPU', mode, gpu)
    if (gpu === 'No WebGL 2 context') continue
    await page.goto(url, { waitUntil:'domcontentloaded', timeout:45_000 })
    await page.locator('#loading').waitFor({state:'hidden',timeout:40_000})
    loaded = true
  } catch(e) {
    console.log('Startup diagnostic', mode, await page.locator('body').innerText({timeout:3000}).catch(()=>''), String(e).slice(0,300))
  } finally { await browser.close() }
  if (loaded) {
    const result=spawnSync(process.execPath,['tools/traveler-pages.browser.mjs',url],{stdio:'inherit',env:process.env})
    process.exit(result.status ?? 1)
  }
}
throw Error('No WebGL 2 backend on this hosted machine entered the game')
