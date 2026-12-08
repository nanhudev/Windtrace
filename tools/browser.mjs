import { chromium } from 'playwright-core'
import { existsSync } from 'node:fs'
export async function launch(size = { width: 1280, height: 720 }) {
  const locations = [
    process.env.WINDTRACE_CHROME,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ].filter(Boolean)
  const executablePath = locations.find(existsSync)
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--ignore-gpu-blocklist',
      ...(process.env.WINDTRACE_QA_ANGLE ? ['--use-gl=angle', '--use-angle=' + process.env.WINDTRACE_QA_ANGLE] : []),
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
      '--enable-unsafe-swiftshader',
    ],
  })
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: 1 })
  page.on('pageerror', (e) => console.error('PAGE', e.message))
  return { browser, page }
}
export const url = process.env.WINDTRACE_URL || 'http://127.0.0.1:4187'
