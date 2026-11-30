// Stills of the awards lab at projector size, taken at set moments of a play, for checking a scene by eye.
//   node tools/awards-shots.mjs <out-folder> [wall|reel] [cx|spark|judgment] [1280x720]
// The lab must be running (npx vite --config vite.lab.config.ts). Stills show real builders when the lab was
// started with AWARDS_SPINE, so the out-folder is never inside this repo.
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const [out, concept = 'wall', prize = 'judgment', size = '1280x720'] = process.argv.slice(2)
if (!out) { console.error('usage: node tools/awards-shots.mjs <out-folder> [wall|reel] [prize] [WxH]'); process.exit(2) }
if (path.resolve(out).startsWith(path.resolve(import.meta.dirname, '..'))) { console.error('the out-folder must be outside the repo'); process.exit(2) }
const [width, height] = size.split('x').map(Number)
const hold = 3000
// milliseconds after the page opens; the reveal starts at `hold`
const moments = [1500, 2900, hold + 700, hold + 1700, hold + 2300, hold + 3000, hold + 3600, hold + 4500, hold + 5100, hold + 5800, hold + 8500]

fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width, height } })
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
await page.goto(`http://127.0.0.1:5199/awards-lab.html?play=${concept}&prize=${prize}&hold=${hold}`)
await page.waitForSelector('[data-testid="board-awards"]')
const t0 = Date.now()
for (const ms of moments) {
  await page.waitForTimeout(Math.max(0, ms - (Date.now() - t0)))
  await page.screenshot({ path: path.join(out, `${concept}-${prize}-${width}-${String(ms).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 82 })
}
console.log(errors.length ? `ERRORS\n${errors.join('\n')}` : `ok: ${moments.length} stills in ${out}`)
// a browser that will not close must not hold the run open
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 5000))])
process.exit(errors.length ? 1 : 0)
