import { Readable, Writable } from 'node:stream'
import { createServer } from 'vite'

export async function mountReview(page, origin) {
  await page.routeWebSocket(/\/\?token=/, ws => ws.send(JSON.stringify({ type: 'connected' })))
  const vite = await createServer({ server: { middlewareMode: true, hmr: false, watch: null } })
  await page.route(origin + '/**', async route => {
    const info = new URL(route.request().url())
    const req = Readable.from([])
    req.url = info.pathname + info.search
    req.method = route.request().method()
    req.headers = { ...route.request().headers(), host: info.host }
    const headers = {}
    const chunks = []
    const res = new Writable({
      write(data, _, done) { chunks.push(data); done() },
    })
    res.statusCode = 200
    res.getHeader = key => headers[key.toLowerCase()]
    res.getHeaders = () => ({ ...headers })
    res.hasHeader = key => key.toLowerCase() in headers
    res.removeHeader = key => delete headers[key.toLowerCase()]
    res.setHeader = (key, value) => { headers[key.toLowerCase()] = String(value); return res }
    res.writeHead = (code, values) => {
      res.statusCode = code
      if (values) for (const [key, value] of Object.entries(values)) res.setHeader(key, value)
      return res
    }
    await new Promise(resolve => {
      res.once('finish', resolve)
      vite.middlewares(req, res, e => {
        res.statusCode = e ? 500 : 404
        res.end(e ? String(e.stack ?? e) : 'Not found')
      })
    })
    delete headers['content-length']
    await route.fulfill({ status: res.statusCode, headers, body: Buffer.concat(chunks) })
  })
  return vite
}
