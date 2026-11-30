// A tiny static server for the built app, at the same path GitHub Pages uses (/demo-day/).
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain', '.png': 'image/png', '.json': 'application/json' }

export function serve(dist, port = 0) {
  return new Promise((resolve) => {
    const server = createServer(async (req, res) => {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname)
      if (!p.startsWith('/demo-day/')) { res.writeHead(302, { Location: '/demo-day/' }); return res.end() }
      p = p.slice('/demo-day/'.length) || 'index.html'
      try {
        const body = await readFile(join(dist, normalize(p)))
        res.writeHead(200, { 'Content-Type': TYPES[extname(p)] ?? 'application/octet-stream' })
        res.end(body)
      } catch { res.writeHead(404); res.end('not found') }
    })
    server.listen(port, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}/demo-day/`, close: () => server.close() }))
  })
}
