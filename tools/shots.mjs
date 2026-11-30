// shots.mjs <out-dir> <password> [base-url]: phone-size pictures of the guide, for judging by eye.
// With no base-url it serves ./dist itself. The password is passed in; it is never written in this repo.
import { chromium, devices } from 'playwright'
import { mkdir } from 'node:fs/promises'
import { serve } from './serve.mjs'

const [out, password, base] = process.argv.slice(2)
if (!out || !password) { console.error('usage: shots.mjs <out-dir> <password> [base-url]'); process.exit(2) }
await mkdir(out, { recursive: true })
const local = base ? null : await serve(new URL('../dist/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
const url = base ?? local.url
const browser = await chromium.launch()
const ctx = await browser.newContext({ ...devices['iPhone 14'] })
const page = await ctx.newPage()
const errors = []
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
page.on('pageerror', (e) => errors.push(String(e)))

await page.goto(url)
await page.getByLabel('Password').waitFor()
await page.screenshot({ path: `${out}/1-gate.png` })
await page.getByLabel('Password').fill('not-the-password')
await page.getByRole('button', { name: 'Open the guide' }).click()
await page.getByRole('alert').waitFor()
await page.screenshot({ path: `${out}/2-gate-wrong.png` })
await page.getByLabel('Password').fill(password)
await page.getByRole('button', { name: 'Open the guide' }).click()
await page.getByTestId('ventures').locator('li').first().waitFor()
await page.waitForLoadState('networkidle')
await page.screenshot({ path: `${out}/3-guide.png` })
await page.screenshot({ path: `${out}/3-guide-full.png`, fullPage: true })
await page.locator('[data-n="20"]').click()
await page.waitForTimeout(700)
await page.screenshot({ path: `${out}/4-venture.png` })
await page.mouse.wheel(0, 700); await page.waitForTimeout(500)
await page.screenshot({ path: `${out}/4-venture-scrolled.png` })
await page.goBack()
await page.locator('[data-n="15"]').click()   // a builder whose demo card is not in yet
await page.waitForTimeout(500)
await page.screenshot({ path: `${out}/5-venture-no-card.png` })
await page.mouse.wheel(0, 500); await page.waitForTimeout(400)
await page.screenshot({ path: `${out}/5-venture-no-card-scrolled.png` })

const wide = await browser.newContext({ viewport: { width: 1280, height: 900 } })
const p2 = await wide.newPage()
await p2.goto(url)
await p2.getByLabel('Password').fill(password)
await p2.getByRole('button', { name: 'Open the guide' }).click()
await p2.getByTestId('ventures').locator('li').first().waitFor()
await p2.waitForLoadState('networkidle')
await p2.screenshot({ path: `${out}/6-guide-desktop.png` })
console.log(errors.length ? 'console errors:\n' + errors.join('\n') : 'no console errors')
await browser.close()
local?.close()
