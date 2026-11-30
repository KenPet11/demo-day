// looks.mjs <out-dir> <door-code> <host-key> [base-url]: phone-size pictures of the invest flow in each look.
// It opens round one for the pictures, invests as simulated guests (names starting "sim-"), then clears them
// and resets the round. The door code and host key are passed in; they are never written in this repo.
import { chromium, devices } from 'playwright'
import { mkdir } from 'node:fs/promises'
import { serve } from './serve.mjs'

const [out, door, host, base] = process.argv.slice(2)
if (!out || !door || !host) { console.error('usage: looks.mjs <out-dir> <door-code> <host-key> [base-url]'); process.exit(2) }
const U = 'https://iazhmaexqiumxxxkmtaz.supabase.co', K = 'sb_publishable_v7I28MFO2b9itCUNS5jynQ_TukYvsJY'
const rpc = async (name, body) => (await fetch(`${U}/rest/v1/rpc/${name}`, { method: 'POST', headers: { apikey: K, Authorization: `Bearer ${K}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json()

await mkdir(out, { recursive: true })
const local = base ? null : await serve(new URL('../dist/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
const root = base ?? local.url
const looks = (process.env.LOOKS ?? 'board,cash,daylight').split(',')
const started = await rpc('host_round', { p_host: host, p_round: 1, p_action: 'start', p_minutes: 22 })
if (!started.ok) { console.error('could not start the round', started); process.exit(1) }
const browser = await chromium.launch()
const problems = []
try {
  for (const look of looks) {
    const ctx = await browser.newContext({ ...devices['iPhone 14'] })
    const page = await ctx.newPage()
    page.on('pageerror', (e) => problems.push(`${look}: ${e}`))
    page.on('console', (m) => { if (m.type() === 'error') problems.push(`${look}: ${m.text()}`) })
    await page.goto(`${root}?look=${look}#/door/${door}`)
    await page.getByLabel('Your full name').fill(`sim-Looks ${look}`)
    await page.waitForTimeout(500)
    await page.screenshot({ path: `${out}/${look}-0-who.png` })
    await page.getByTestId('join').click()
    await page.getByTestId('ventures').locator('li').first().waitFor()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(600)
    await page.screenshot({ path: `${out}/${look}-1-guide.png` })
    await page.locator('[data-n="19"]').click()   // table 19, round one
    await page.getByTestId('back-it').waitFor()
    await page.waitForTimeout(500)
    await page.screenshot({ path: `${out}/${look}-2-profile.png` })
    await page.getByTestId('back-it').click()
    await page.getByTestId('invest').waitFor()
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${out}/${look}-3-amount-empty.png` })
    for (const k of ['1', '2', '5', '000']) await page.getByRole('button', { name: k, exact: true }).click()
    await page.waitForTimeout(300)
    await page.screenshot({ path: `${out}/${look}-4-amount.png` })
    for (const k of ['0']) await page.getByRole('button', { name: k, exact: true }).click()
    await page.waitForTimeout(300)
    await page.screenshot({ path: `${out}/${look}-5-amount-over.png` })
    await page.getByRole('button', { name: 'Delete a digit' }).click()
    await page.getByTestId('next').click()
    await page.getByTestId('why').fill('He showed what one run costs and where a person still decides.')
    await page.getByTestId('followup').click()
    await page.getByTestId('contact').fill('sim@example.com')
    await page.waitForTimeout(300)
    await page.screenshot({ path: `${out}/${look}-6-reason.png` })
    await page.getByTestId('send').click()
    await page.getByTestId('done-title').waitFor()
    await page.waitForTimeout(1200)
    await page.screenshot({ path: `${out}/${look}-7-done.png` })
    await page.getByRole('button', { name: 'My bets' }).click()
    await page.waitForTimeout(600)
    await page.screenshot({ path: `${out}/${look}-8-account.png` })
    await ctx.close()
    console.log('look', look, 'done')
  }
} finally {
  await browser.close(); local?.close()
  console.log('cleared simulated people:', JSON.stringify(await rpc('host_wipe', { p_host: host, p_what: 'sim' })))
  console.log('round one reset:', (await rpc('host_round', { p_host: host, p_round: 1, p_action: 'reset' })).ok)
}
console.log(problems.length ? 'PROBLEMS:\n' + problems.join('\n') : 'no page errors')
