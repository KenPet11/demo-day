// The real board screen (#/board) with the awards wired in, run against stand-in answers: no database is touched.
// Every call the board makes to the database is answered here from the lab's sample ventures, and the host's taps
// are played by changing what the stand-in `board` call returns. It proves the wiring, not the look.
//   node tools/awards-board-check.mjs <out-folder>
// The lab must be running (npx vite --config vite.lab.config.ts). The out-folder is never inside this repo.
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const out = process.argv[2]
if (!out) { console.error('usage: node tools/awards-board-check.mjs <out-folder>'); process.exit(2) }
if (path.resolve(out).startsWith(path.resolve(import.meta.dirname, '..'))) { console.error('the out-folder must be outside the repo'); process.exit(2) }
fs.mkdirSync(out, { recursive: true })
const base = 'http://127.0.0.1:5199'
const cards = await (await fetch(`${base}/__spine/cards.json`)).json().catch(() => null)
  ?? Array.from({ length: 31 }, (_, i) => ({ n: i + 1, name: `Venture ${i + 1}`, builder: `Builder ${i + 1}`, photo: null }))
const ventures = cards.filter((c) => c.n != null)
const card = (n) => ventures.find((v) => v.n === n) ?? ventures[0]

const hidden = (key) => ({ key, status: 'hidden' })
let awards = { current: null, prizes: ['cx', 'spark', 'judgment'].map(hidden) }
let guideCalls = 0
const fails = []
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) fails.push(what) }

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
await page.route('**/rest/v1/rpc/**', (route) => {
  const name = new URL(route.request().url()).pathname.split('/').pop()
  const now = new Date().toISOString()
  const json = name === 'board' ? { ok: true, now, scene: 'awards', round: null, rounds: [], ventures: ventures.length, lineup: [], pitch: null, practice: null, awards }
    : name === 'guide' ? (guideCalls++, { ok: true, now, updated_at: null, rounds: [], ventures: ventures.map((v) => ({ n: v.n, code: '', round: 1, name: v.name, builder: v.builder, partners: null, objective: null, job: null, job_time: null, video: null, cx_url: null, cx_text: null, photo: v.photo, pitching: false, pitch_order: null })) })
    : { ok: false, code: 'refused', message: 'not answered by the stand-in' }
  return route.fulfill({ contentType: 'application/json', body: JSON.stringify(json) })
})
await page.goto(`${base}/#/board`)
await page.fill('#bk', 'stand-in')
await page.click('button[type=submit]')

await page.waitForSelector('[data-testid="board-podium"]', { timeout: 15000 })
await page.waitForFunction((n) => document.querySelectorAll('.aw-tile').length === n, ventures.length, { timeout: 15000 }).then(() => check(true, `the opening shows all ${ventures.length} faces`), () => check(false, 'the opening shows every face'))
check(await page.locator('.aw-prizes .aw-tab').count() === 3, 'three prize tabs wait under the class')

awards = { current: 'cx', prizes: [{ key: 'cx', status: 'named' }, hidden('spark'), hidden('judgment')] }
await page.waitForSelector('[data-testid="board-prize"]', { timeout: 10000 })
check(await page.getByTestId('board-winner').count() === 0 && await page.getByTestId('board-figure').count() === 0, 'while a prize is held back the board shows no winner and no figure')
await page.waitForTimeout(1500)

awards = { current: 'cx', prizes: [{ key: 'cx', status: 'revealed', winners: [card(5)], detail: '14 votes' }, hidden('spark'), hidden('judgment')] }
await page.waitForSelector('[data-testid="board-reveal"]', { timeout: 15000 })
check((await page.getByTestId('board-winner').innerText()).replace(/\s+/g, ' ').trim() === card(5).builder, 'Best customer experience: the builder named large, after the lights went out')
await page.waitForTimeout(2600)
check((await page.getByTestId('board-figure').innerText()).replace(/\s+/g, ' ').trim() === '14 votes', 'its figure reads 14 votes')
const sizes = await page.evaluate(() => { const px = (sel) => parseFloat(getComputedStyle(document.querySelector(sel)).fontSize); return { winner: px('[data-testid=board-winner]'), prize: px('.aw-words .aw-tab') } })
check(sizes.winner > sizes.prize * 2.5, `the winner's name (${Math.round(sizes.winner)}px) stands well over the prize's tab (${Math.round(sizes.prize)}px)`)
await page.screenshot({ path: path.join(out, 'board-check-cx.jpg'), type: 'jpeg', quality: 80 })

awards = { current: 'judgment', prizes: [{ key: 'cx', status: 'revealed', winners: [card(5)], detail: '14 votes' }, hidden('spark'), { key: 'judgment', status: 'named' }] }
await page.waitForSelector('[data-testid="board-prize"]', { timeout: 10000 })
check(await page.locator('[data-testid="board-figure"]').count() === 0, 'the next prize waits with no figure on the board')
await page.waitForTimeout(1200)
awards = { current: 'judgment', prizes: [{ key: 'cx', status: 'revealed', winners: [card(5)], detail: '14 votes' }, hidden('spark'), { key: 'judgment', status: 'revealed', winners: [{ ...card(9), total: 6450000, room: 1450000, judges: 5000000 }] }] }
await page.waitForSelector('[data-testid="board-reveal"]', { timeout: 15000 })
await page.waitForTimeout(3600)
check((await page.getByTestId('board-figure').innerText()).replace(/\s+/g, ' ').trim() === '$6,450,000', 'the top prize counts up to its dollar amount, and nothing else')

awards = { ...awards, current: 'all' }
await page.waitForSelector('[data-testid="board-all"]', { timeout: 10000 })
check(await page.getByTestId('board-all').getByTestId('board-winner').count() === 2, 'every winner together shows each revealed prize, and only those')
await page.waitForTimeout(1500)
await page.screenshot({ path: path.join(out, 'board-check-all.jpg'), type: 'jpeg', quality: 80 })
check(guideCalls === 1, `the board asked for the class once (${guideCalls})`)
check(errors.length === 0, errors.length ? `no errors on the page: ${errors.join(' | ')}` : 'no errors on the page')

console.log(fails.length ? `BOARD CHECK FAILED: ${fails.length}` : 'BOARD CHECK PASS')
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 5000))])
process.exit(fails.length ? 1 : 0)
