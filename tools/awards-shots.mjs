// Stills of the awards lab, taken at set moments of a play, for checking a scene by eye.
//   node tools/awards-shots.mjs <out-folder> <play> [WxH] [moments]
//   play     show | open | all | tie | cx | spark | judgment      (what the lab's buttons play);
//            "judgment&w=29" makes venture 29 the winner, to see any name at reveal size
//   WxH      1280x720 (default), 1920x1080, or a phone held upright such as 390x844
//   moments  milliseconds after the page opens, comma separated; a prize waits 3000 before its reveal
// The lab must be running (npx vite --config vite.lab.config.ts). Stills show real builders when the lab was
// started with AWARDS_SPINE, so the out-folder is never inside this repo.
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const [out, play = 'judgment', size = '1280x720', at] = process.argv.slice(2)
if (!out) { console.error('usage: node tools/awards-shots.mjs <out-folder> <play> [WxH] [moments]'); process.exit(2) }
if (path.resolve(out).startsWith(path.resolve(import.meta.dirname, '..'))) { console.error('the out-folder must be outside the repo'); process.exit(2) }
const [width, height] = size.split('x').map(Number)
const hold = 3000
const moments = at ? at.split(',').map(Number)
  : play === 'open' || play === 'all' ? [600, 2600]
  : [1500, hold + 1700, hold + 3600, hold + 4700, hold + 5300, hold + 6100, hold + 9000]

fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width, height } })
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
await page.goto(`http://127.0.0.1:5199/awards-lab.html?play=${play}&hold=${hold}`)
await page.waitForSelector('[data-testid="board-awards"]')
const t0 = Date.now()
for (const ms of moments) {
  await page.waitForTimeout(Math.max(0, ms - (Date.now() - t0)))
  await page.screenshot({ path: path.join(out, `${play.replace(/\W+/g, '-')}-${width}-${String(ms).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 82 })
}
// nothing may stand outside the frame: every word and face inside the viewport
const outside = await page.evaluate(() => [...document.querySelectorAll('.aw-hero *, .aw-all *, .aw-top:not(.gone) *, .aw-prizes:not(.gone) *')].filter((el) => {
  if (el.closest('.aw-cut') || getComputedStyle(el).opacity === '0') return false
  const r = el.getBoundingClientRect()
  return r.width > 0 && (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1)
}).map((el) => el.className || el.tagName))
if (outside.length) errors.push(`outside the frame: ${[...new Set(outside)].join(', ')}`)
console.log(errors.length ? `ERRORS ${play} ${size}\n${errors.join('\n')}` : `ok ${play} ${size}: ${moments.length} stills`)
// a browser that will not close must not hold the run open
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 5000))])
process.exit(errors.length ? 1 : 0)
