import fs from 'node:fs'
import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// The awards lab: the board's awards scenes on sample data, so they can be judged without the live app.
//   npx vite --config vite.lab.config.ts        then open http://127.0.0.1:5199/awards-lab.html
// The builders' real names and faces are read at run time from a folder outside this repo, named by the
// AWARDS_SPINE environment variable (it holds ventures.json and photos/). Nothing of theirs is ever written
// here: this repo is public. Without that folder the lab runs on made-up ventures with initials for faces.
function spine(): Plugin {
  const dir = process.env.AWARDS_SPINE
  return {
    name: 'awards-lab-spine',
    configureServer(server) {
      server.middlewares.use('/__spine', (req, res) => {
        const url = decodeURIComponent((req.url ?? '').split('?')[0])
        try {
          if (!dir) throw new Error('AWARDS_SPINE is not set')
          if (url === '/cards.json') {
            const raw = JSON.parse(fs.readFileSync(path.join(dir, 'ventures.json'), 'utf8')) as { ventures: { table: number; venture: string; name: string; photo?: string | null }[] }
            const cards: { n?: number; name: string; builder: string | null; photo: string | null }[] = raw.ventures.map((v) => ({ n: v.table, name: v.venture, builder: v.name, photo: v.photo ? `/__spine/${v.photo}` : null }))
            // classmates with no venture of their own, named at run time: AWARDS_CLASSMATES="First Last=photo.jpg;Another Name"
            for (const one of (process.env.AWARDS_CLASSMATES ?? '').split(';').map((x) => x.trim()).filter(Boolean)) {
              const [name, file] = one.split('=')
              cards.push({ name: name.trim(), builder: null, photo: file ? `/__spine/photos/${file.trim()}` : null })
            }
            res.setHeader('Content-Type', 'application/json')
            res.setHeader('Cache-Control', 'no-store')
            res.end(JSON.stringify(cards))
            return
          }
          const m = /^\/photos\/([\w.-]+\.(jpe?g|png|webp))$/i.exec(url)
          if (!m) throw new Error('not found')
          const file = path.join(dir, 'photos', m[1])
          if (!fs.existsSync(file)) throw new Error('not found')
          res.setHeader('Content-Type', /png$/i.test(m[2]) ? 'image/png' : /webp$/i.test(m[2]) ? 'image/webp' : 'image/jpeg')
          res.setHeader('Cache-Control', 'max-age=3600')
          fs.createReadStream(file).pipe(res)
        } catch (e) {
          res.statusCode = 404
          res.end(e instanceof Error ? e.message : 'not found')
        }
      })
    },
  }
}

export default defineConfig({
  base: '/',
  plugins: [react(), tailwindcss(), spine()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
  server: { host: '127.0.0.1', port: 5199, strictPort: true },
})
