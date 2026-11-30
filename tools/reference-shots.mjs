// reference-shots.mjs <out-dir>: phone-size pictures of public pages of real money apps, to judge our level of finish against.
import { chromium, devices } from 'playwright'
const out = process.argv[2]
const pages = [
  ['polymarket', 'https://polymarket.com/'],
  ['kalshi', 'https://kalshi.com/'],
  ['cashapp', 'https://cash.app/'],
  ['robinhood', 'https://robinhood.com/us/en/'],
  ['linear', 'https://linear.app/'],
  ['replit', 'https://replit.com/'],
]
const browser = await chromium.launch()
for (const [name, url] of pages) {
  const ctx = await browser.newContext({ ...devices['iPhone 14'] })
  const page = await ctx.newPage()
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 })
    await page.waitForTimeout(3500)
    await page.screenshot({ path: `${out}/${name}.png` })
    console.log('ok', name, await page.title())
  } catch (e) { console.log('skipped', name, String(e).slice(0, 80)) }
  await ctx.close()
}
await browser.close()
