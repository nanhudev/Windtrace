import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
// Development-only capture endpoint, bound to loopback by Vite. The browser submits its own rendered pixels.
export function qaCapture() {
  return {
    name: 'windtrace-local-qa',
    configureServer(server) {
      server.middlewares.use('/__windtrace_capture', async (req, res) => {
        const url = new URL(req.url, 'http://localhost'),
          name = url.searchParams.get('name') || '',
          addr = req.socket.remoteAddress
        if (
          !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(addr) ||
          req.method !== 'POST' ||
          !(
            /^([a-zA-Z0-9-]{1,42})\.(png|json)$/.test(name) ||
            /^V01-gameplay\.(mp4|webm)$/.test(name)
          ) ||
          (req.headers.origin &&
            !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(req.headers.origin))
        ) {
          res.statusCode = 400
          res.end()
          return
        }
        try {
          let size = 0
          const parts = []
          for await (const buf of req) {
            size += buf.length
            if (
              size > (name.startsWith('V01-gameplay.') ? 28_000_000 : 6_000_000)
            )
              throw Error('size')
            parts.push(buf)
          }
          const content = Buffer.concat(parts)
          if (
            name.endsWith('.png') &&
            !content
              .subarray(0, 8)
              .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
          )
            throw Error('PNG')
          if (name.endsWith('.json')) JSON.parse(content.toString())
          if (
            name.endsWith('.mp4') &&
            content.toString('ascii', 4, 8) !== 'ftyp'
          )
            throw Error('MP4')
          if (name.endsWith('.webm') && content.readUInt32BE(0) !== 0x1a45dfa3)
            throw Error('WebM')
          await mkdir('QA', { recursive: true })
          await writeFile(path.join('QA', name), content)
          res.end('OK')
        } catch {
          res.statusCode = 400
          res.end('Invalid capture')
        }
      })
    },
  }
}
