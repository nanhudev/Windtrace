// Dependency-free, loopback-only server for the packaged build.
import http from 'node:http'
import { createReadStream, existsSync, readFileSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { dirname, extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../dist')
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const arg = process.argv.indexOf('--port'),
  port = Number(arg < 0 ? 4188 : process.argv[arg + 1])
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw Error('端口须为 1–65535 的整数。')
if (!existsSync(resolve(root, 'index.html')))
  throw Error('没有找到 dist。请先运行 npm ci 和 npm run build。')
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.png': 'image/png',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
}
const server = http.createServer(async (req, res) => {
  try {
    if (!['GET', 'HEAD'].includes(req.method || '')) {
      res.writeHead(405)
      res.end()
      return
    }
    const pathname = decodeURIComponent(
      new URL(req.url || '/', 'http://localhost').pathname,
    )
    const file = resolve(
      root,
      '.' + (pathname === '/' ? '/index.html' : pathname),
    )
    if (!file.startsWith(root + sep)) {
      res.writeHead(403)
      res.end()
      return
    }
    const info = await stat(file)
    if (!info.isFile()) throw Error('Missing asset')
    res.writeHead(200, {
      'Content-Type': types[extname(file)] || 'application/octet-stream',
      'Content-Length': info.size,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    })
    if (req.method === 'HEAD') {
      res.end()
      return
    }
    const stream = createReadStream(file)
    stream.on('error', () => res.destroy())
    stream.pipe(res)
  } catch {
    if (!res.headersSent) res.writeHead(404)
    res.end()
  }
})
server.on('error', (err) => {
  console.error(
    err.code === 'EADDRINUSE'
      ? '端口已被使用。用 node tools/serve.mjs --port 4190 指定其他本地端口。'
      : err.message,
  )
  process.exitCode = 1
})
server.listen(port, '127.0.0.1', () =>
  console.log(
    '风息之刃 V' + version + '  http://127.0.0.1:' + port + '/  ·  Ctrl+C 停止',
  ),
)
