// host-e2e.mjs <door-code> <host-key> <password> <shots-dir> [base-url]: the whole day, rehearsed.
// A host on a phone-size screen runs it the way Tuesday runs: the practice bet, the judges, a short round that
// locks at zero, her picks and the pitch list that builds itself, the pitches stepped through on one button (the
// judges' money opening by itself with the first), the reveal, the Money tab. A board at projector size and one at
// phone size watch. Simulated people ("sim-") do the investing. Pictures of every screen go to <shots-dir>.
// Everything it makes is cleared at the end; the record of bets (app.investment_log) is left for `host.py wipe log`.
import { chromium, devices } from 'playwright'
import { mkdir } from 'node:fs/promises'
import { serve } from './serve.mjs'

const [door, host, password, out, base] = process.argv.slice(2)
if (!door || !host || !password || !out) { console.error('usage: host-e2e.mjs <door-code> <host-key> <password> <shots-dir> [base-url]'); process.exit(2) }
await mkdir(out, { recursive: true })
const U = 'https://iazhmaexqiumxxxkmtaz.supabase.co', K = 'sb_publishable_v7I28MFO2b9itCUNS5jynQ_TukYvsJY'
const rpc = async (name, body) => (await fetch(`${U}/rest/v1/rpc/${name}`, { method: 'POST', headers: { apikey: K, Authorization: `Bearer ${K}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json()
const hostRpc = (name, body = {}) => rpc(name, { p_host: host, ...body })
const local = base ? null : await serve(new URL('../dist/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
const root = base ?? local.url
const results = []
const check = (ok, what, detail = '') => { results.push({ ok, what, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? '  [' + detail + ']' : ''}`) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const WHY = 'ran the whole job live'
const SECRET = /"(winners|detail|total|room|judges|backers)"/

const before = await hostRpc('host_state')
if (!before.ok) { console.error('the host key did not open the host screen'); process.exit(2) }
const g = await rpc('guide', { p_key: door })
const byN = Object.fromEntries(g.ventures.map((v) => [v.n, v]))
const STU = 'sim-student-host', JUDGE = 'sim-judge-host'
const fresh = async () => {
  for (const r of [1, 2, 3]) await hostRpc('host_round', { p_round: r, p_action: 'reset' })
  await hostRpc('host_pitching', { p_ns: [] })
  await hostRpc('host_stage', { p_scene: 'reset' })
  return hostRpc('host_wipe', { p_what: 'sim' })
}
await fresh()
await hostRpc('host_picks', { p_ns: [] })   // her picks are put back at the end, exactly as they were found
await hostRpc('host_seed', { p: { people: [
  { token: STU, role: 'student', name: 'sim-Student Host', email: 'sim@example.edu', venture_code: byN[1].code, walk_round: 2, blocked_codes: [byN[1].code, byN[2].code] },
  { token: JUDGE, role: 'judge', name: 'sim-Judge Host', venture_code: null, walk_round: null },
] } })
await hostRpc('host_mark_sim', { p_tokens: [STU, JUDGE] })

const browser = await chromium.launch()
const errors = []
const open = async (opts) => {
  const ctx = await browser.newContext(opts)
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()) })
  return page
}
const tight = []
let L1, L2
const shot = async (page, name) => {
  const over = await page.evaluate(() => { const m = document.querySelector('.board .b-main'); return m ? Math.max(m.scrollHeight - m.clientHeight, m.scrollWidth - m.clientWidth) : 0 })
  if (over > 2) tight.push(`${name} by ${over}px`)
  // a picture is a record, not a check: moving things are frozen for it (the rolling digits never settle on a busy
  // laptop, and one picture timing out must not end the rehearsal), and a picture that cannot be taken is only noted
  await page.screenshot({ path: `${out}/${name}.png`, animations: 'disabled', timeout: 60000 }).catch((e) => console.log(`NOTE  no picture of ${name}: ${String(e).slice(0, 80)}`))
}
const scene = (page, want) => page.locator(`[data-testid="board"][data-scene="${want}"]`).waitFor({ timeout: 10000 })
// the winner's name as the room reads it: it may stand on two or three lines
const underOn = async (page) => (await page.locator('[data-testid=board-reveal] .aw-by').first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim()
const winnerOn = async (page) => (await page.locator('[data-testid=board-reveal] [data-testid=board-winner]').first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim()
const tab = async (page, id) => { await page.locator(`[data-tab="${id}"]`).click(); await sleep(250) }
const twice = async (page, first, second) => { await page.getByRole('button', { name: first }).click(); await page.getByRole('button', { name: second }).click() }

try {
  // ---------- the doors
  const stranger = await open({ ...devices['iPhone 14'] })
  let calls = 0
  stranger.on('request', (r) => { if (r.url().includes('supabase.co')) calls++ })
  await stranger.goto(`${root}#/host`)
  await stranger.getByLabel('Host key').waitFor()
  await stranger.goto(`${root}#/board`); await stranger.reload()
  await stranger.getByLabel('Password').waitFor()
  check(calls === 0, 'signed out, the host screen and the board each ask for a key and make no call to the database', `${calls} calls`)
  await stranger.goto(`${root}#/host`); await stranger.reload()
  await stranger.getByLabel('Host key').fill(password)
  await stranger.getByRole('button', { name: 'Open the host screen' }).click()
  await stranger.getByText('That is not the host key.').waitFor()
  check(true, 'the guide password does not open the host screen')
  await shot(stranger, 'host-0-key')
  for (const fn of ['host_state', 'host_totals', 'host_ledger', 'host_guide']) {
    const r = await rpc(fn, { p_host: door })
    if (r.ok !== false || r.code !== 'host') check(false, `${fn} must refuse the room code`, JSON.stringify(r).slice(0, 80))
  }
  check(true, 'the database refuses the host screen, the count, the ledger and the host guide to someone holding only the room code')
  // the first screen, the name step it leads to, and the page of the venture that takes feedback only: pictures for review
  await stranger.goto(root); await stranger.reload()
  await stranger.getByLabel('Password').waitFor(); await sleep(1300); await shot(stranger, 'gate-1-first-screen')
  await stranger.getByLabel('Password').fill('not-it'); await stranger.getByRole('button', { name: 'Open the guide' }).click()
  await stranger.getByRole('alert').waitFor(); await sleep(500); await shot(stranger, 'gate-2-wrong-password')
  await stranger.getByLabel('Password').fill(password); await stranger.getByRole('button', { name: 'Open the guide' }).click()
  await stranger.getByLabel('Your full name').waitFor(); await sleep(700); await shot(stranger, 'gate-3-name-step')
  await stranger.getByTestId('just-looking').click()
  const quietOne = g.ventures.find((v) => v.feedback_only)
  if (quietOne) {
    await stranger.goto(`${root}#/venture/${quietOne.n}`)
    await stranger.getByTestId('feedback-box').waitFor(); await sleep(600); await shot(stranger, 'feedback-1-page-top')
    await stranger.getByTestId('feedback').fill('The demo ran clean and the ask was sharp'); await stranger.getByTestId('feedback').scrollIntoViewIfNeeded(); await sleep(400); await shot(stranger, 'feedback-2-box')
  }
  const wideGate = await open({ viewport: { width: 1280, height: 800 } })
  await wideGate.goto(root); await wideGate.getByLabel('Password').waitFor(); await sleep(1300); await shot(wideGate, 'laptop-gate-1-first-screen')
  await wideGate.context().close()
  await stranger.context().close()

  const hostPage = await open({ ...devices['iPhone 14'] })
  await hostPage.goto(`${root}#/host/${host}`)
  await hostPage.getByTestId('host').waitFor()
  await hostPage.getByTestId('practice-card').waitFor()
  check(await hostPage.evaluate(() => location.hash) === '#/host', 'the host link opens the host screen and leaves no key in the address bar')
  await shot(hostPage, 'host-1-start')

  const board = await open({ viewport: { width: 1920, height: 1080 } })
  await board.goto(`${root}#/board`)
  await board.getByLabel('Password').fill(password)
  await board.getByRole('button', { name: 'Open the board' }).click()
  await scene(board, 'welcome')
  const hello = (await board.getByTestId('board-welcome').innerText()).replace(/\s+/g, ' ')
  check(/\d+ Ventures\. 45 Days\. Fund the Builder who demonstrates the strongest AI judgment\./.test(hello), 'the board opens with the guide password and says welcome, in three beats', hello)
  check(/^\d{1,2}:\d\d [AP]M$/.test((await board.getByTestId('board-time').innerText()).trim()), 'the welcome board shows the time of day while the room waits')
  await sleep(600); await shot(board, 'board-01-welcome')
  const phone = await open({ ...devices['iPhone 14'] })
  await phone.goto(`${root}#/board`)
  await phone.getByLabel('Password').fill(door)
  await phone.getByRole('button', { name: 'Open the board' }).click()
  await scene(phone, 'welcome')
  await sleep(600); await shot(phone, 'phone-board-01-welcome')

  // ---------- the kickoff practice bet
  await hostPage.getByTestId('practice-on').click()
  await scene(board, 'practice')
  check((await board.getByText('Watch one bet land').count()) === 1, 'starting practice puts the practice scene on the board, waiting')
  await sleep(600); await shot(board, 'board-02-practice-waiting'); await shot(hostPage, 'host-2-practice-on')
  await hostPage.getByTestId('practice-go').click()
  await hostPage.getByTestId('ventures').locator('li').first().waitFor()
  check((await hostPage.getByTestId('practice-strip').count()) === 1, 'the practice bet is made in the app itself, as a guest sees it, marked as practice money')
  await hostPage.waitForLoadState('networkidle'); await sleep(600); await shot(hostPage, 'practice-1-guide')
  await hostPage.locator('[data-n="3"]').click()
  await hostPage.getByTestId('back-it').click()
  await hostPage.getByTestId('invest').waitFor()
  for (const k of ['2', '5', '0', '000']) await hostPage.getByRole('button', { name: k, exact: true }).click()
  await sleep(400); await shot(hostPage, 'practice-2-amount')
  await hostPage.getByTestId('next').click()
  await hostPage.locator('[data-testid=invest] [data-testid=why]').fill('The demo ran the whole job live in front of me')
  await sleep(500); await shot(hostPage, 'practice-3-why')
  await hostPage.getByTestId('send').click()
  await hostPage.getByTestId('done-title').waitFor()
  await sleep(900); await shot(hostPage, 'practice-4-receipt')
  await board.getByTestId('board-practice').waitFor({ timeout: 10000 })
  const practiceText = (await board.getByTestId('board-practice').innerText()).replace(/\s+/g, ' ')
  check(/Kendyl backed/.test(practiceText) && /\$250,000/.test(practiceText) && practiceText.includes(byN[3].name) && /whole job live/.test(practiceText), 'the practice bet lands on the board: who, how much, which venture, why', practiceText.slice(0, 110))
  await sleep(900); await shot(board, 'board-03-practice-bet')
  await phone.getByTestId('board-practice').waitFor({ timeout: 10000 }); await sleep(900); await shot(phone, 'phone-board-03-practice-bet')
  const afterPractice = await hostRpc('host_totals')
  check(afterPractice.ventures.every((v) => v.total === 0) && (await hostRpc('host_state')).counts.bets === 0, 'the practice bet is in no account and not in the count')
  await hostPage.getByTestId('practice-chip').click()
  await hostPage.getByTestId('practice-card').waitFor()
  await hostPage.getByTestId('practice-clear').click()
  await board.getByText('Watch one bet land').waitFor({ timeout: 10000 })
  await hostPage.getByTestId('practice-off').click()
  await scene(board, 'welcome')
  check((await rpc('board', { p_key: door })).practice === null, 'clearing the bet and ending practice leave nothing of it')

  // ---------- judges: who is here
  const row = hostPage.getByTestId('judges-card').locator('li').filter({ hasText: 'sim-Judge Host' })
  await hostPage.getByTestId('judges-card').getByText('5 here, $5M each').waitFor()
  await row.getByRole('switch').click()
  await hostPage.getByTestId('judges-card').getByText('4 here, $5M each').waitFor()
  check(!/20M|split/i.test(await hostPage.getByTestId('judges-card').innerText()), 'marking a judge not here takes only that judge out: the others stay at $5M each, and nothing speaks of a shared $20M', 'five here at $5M each with the rehearsal judge; four here at $5M each without')
  await shot(hostPage, 'host-3-judges')
  await row.getByRole('switch').click()
  await hostPage.getByTestId('judges-card').getByText('5 here, $5M each').waitFor()

  // ---------- round one: a one-minute round that locks itself
  await tab(hostPage, 'rounds')
  const r1 = hostPage.getByTestId('round-1')
  for (let i = 0; i < 21; i++) await r1.getByLabel('One minute less').click()
  check((await hostPage.getByTestId('minutes-1').innerText()).trim() === '1 minute', 'the host sets how long a round runs')
  await shot(hostPage, 'host-4-round-ready')
  await hostPage.getByTestId('start-1').click()
  const started = Date.now()
  await scene(board, 'round')
  await board.getByTestId('board-clock').waitFor()
  check(/^(1:00|0:\d\d)$/.test((await board.getByTestId('board-clock').innerText()).trim()), 'starting round one puts its countdown on the board')
  check((await board.getByTestId('board-time').count()) === 0, 'once a round runs, the only clock on the board is its countdown')
  await sleep(500); await shot(board, 'board-04-round'); await shot(hostPage, 'host-5-round-live')
  await scene(phone, 'round'); await sleep(500); await shot(phone, 'phone-board-04-round')
  const guests = []
  for (const name of ['sim-Guest One', 'sim-Guest Two', 'sim-Guest Three']) guests.push((await rpc('join', { p_key: door, p_name: name })).token)
  const r1bets = [[3, 250000], [5, 125000], [7, 125000]]
  let landed = 0
  for (const t of guests) for (const [n, a] of r1bets) if ((await rpc('invest', { p_token: t, p_venture: n, p_amount: a, p_reason: WHY })).ok) landed++
  check(landed === 9, 'three simulated guests each back three ventures in round one', `${landed} of 9 bets`)
  // and each gives their one vote for Best customer experience: two for venture 5, one for venture 3
  const voted = []
  for (const [i, n] of [[0, 5], [1, 5], [2, 3]]) voted.push((await rpc('cx_vote', { p_token: guests[i], p_venture: n })).ok)
  check(voted.every(Boolean) && !/"votes"|"voted"/.test(JSON.stringify([await rpc('board', { p_key: door }), await rpc('guide', { p_key: door })])), 'they vote for Best customer experience in the app, and the count reaches nobody but the host')
  check(!SECRET.test(JSON.stringify(await rpc('board', { p_key: door }))), 'with money down, the board the room can load carries no total')
  await hostPage.getByTestId('extend-1').click(); await sleep(600)
  const leftAfter = (await hostRpc('host_state')).rounds[0]
  check(Date.parse(leftAfter.closes_at) - Date.parse(leftAfter.opens_at) > 110000, 'the host can add a minute to a live round')
  await hostRpc('host_round', { p_round: 1, p_action: 'start', p_minutes: 0.2 })   // the rehearsal does not wait two minutes: a 12-second round
  await board.getByTestId('board-locked').waitFor({ timeout: 30000 })
  const late = await rpc('invest', { p_token: guests[0], p_venture: 9, p_amount: 1000, p_reason: WHY })
  check(late.ok === false && late.code === 'locked', 'at zero the round locks itself: the board says Locked and a late bet is refused', `${Math.round((Date.now() - started) / 1000)}s after the first start`)
  await sleep(600); await shot(board, 'board-05-locked'); await shot(hostPage, 'host-6-round-locked')

  // ---------- round two: locked by hand
  await hostPage.getByTestId('start-2').click()
  await board.getByTestId('board-clock').waitFor({ timeout: 10000 })
  check(/^2[12]:\d\d$/.test((await board.getByTestId('board-clock').innerText()).trim()), 'round two starts at 22 minutes unless the host changes it')
  for (const [n, a] of [[4, 500000], [6, 250000], [8, 250000]]) await rpc('invest', { p_token: STU, p_venture: n, p_amount: a, p_reason: WHY })
  await rpc('invest', { p_token: guests[0], p_venture: 6, p_amount: 125000, p_reason: WHY })   // venture 6 now ties ventures 5 and 7 on the room's money
  await twice(hostPage.getByTestId('round-2'), 'Lock now', 'Tap again to lock')
  await board.getByTestId('board-locked').waitFor({ timeout: 10000 })
  check((await rpc('invest', { p_token: STU, p_venture: 10, p_amount: 1000, p_reason: WHY })).code === 'locked', 'the host locks a round early with two taps')

  // ---------- who pitches: her picks, set ahead, and a list that builds itself
  // the room's money now: 3 $750K, 4 $500K, then 5, 7 and 6 on $375K (5 and 7 with three backers, 6 with two)
  await tab(hostPage, 'pitches')
  await hostPage.getByTestId('pick-search').fill('09')
  await hostPage.locator('[data-pick="9"]').click()
  await hostPage.getByTestId('picks').locator('li').first().waitFor()
  const quiet = g.ventures.find((v) => v.feedback_only)
  if (quiet) {
    await hostPage.getByTestId('pick-search').fill(quiet.name)
    await sleep(300)
    check((await hostPage.locator(`[data-pick="${quiet.n}"]`).count()) === 0 && (await hostRpc('host_picks', { p_ns: [9, quiet.n] })).code === 'not_eligible', 'the venture that takes feedback only cannot be one of her picks: the screen does not offer it and the database refuses it')
    await hostPage.getByTestId('pick-search').fill('')
  }
  const told = JSON.stringify([await rpc('board', { p_key: door }), await rpc('guide', { p_key: door }), await rpc('me', { p_token: STU })])
  check((await hostRpc('host_state')).picks.join(',') === '9' && !told.includes('"picks"'), 'her pick is saved the moment she taps, and told to nobody but the host screen')
  await shot(hostPage, 'host-7a-picks')
  await hostPage.getByTestId('build-list').click()
  await hostPage.locator('[data-draft]').first().waitFor()
  const built = await hostPage.locator('[data-draft]').evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-draft'))))
  check([...built].sort((a, b) => a - b).join(',') === '3,4,5,7,9', 'one tap builds the list: her pick and the four ventures the room put the most money into', `as built: ventures ${built.join(', ')}`)
  const tie = (await hostPage.getByTestId('tied').innerText()).replace(/\s+/g, ' ')
  check(/tie for the last place/i.test(tie) && tie.includes(byN[6].name), 'a venture that tied for the last place is named, so she can add it', tie.slice(0, 120))
  check(!(await rpc('guide', { p_key: door })).ventures.some((v) => v.pitching) && (await rpc('board', { p_key: door })).lineup.length === 0, 'nobody sees the list until the host announces it')
  await shot(hostPage, 'host-7-pitchers-draft')
  // she can still change it: by hand is the fallback
  await hostPage.getByTestId('pitcher-search').fill('06'); await hostPage.locator('[data-add="6"]').click()
  check((await hostPage.locator('[data-draft]').count()) === 6, 'a venture can still be added by hand, by number or name')
  if (quiet) {
    await hostPage.getByTestId('pitcher-search').fill(quiet.name)
    await hostPage.getByTestId('barred').waitFor()
    const refusedPitch = await hostRpc('host_pitching', { p_ns: [3, quiet.n] })
    check((await hostPage.locator(`[data-add="${quiet.n}"]`).count()) === 0 && /not in the final pitches/.test(await hostPage.getByTestId('barred').innerText()) && refusedPitch.code === 'not_eligible',
      'the venture that takes feedback only is never offered as a pitcher: the host screen says why, and the database refuses the list')
    await hostPage.getByTestId('pitcher-search').fill('')
  }
  for (const n of [6, 7, 5]) await hostPage.getByRole('button', { name: `Take ${byN[n].name} off the list` }).click()
  check((await hostPage.locator('[data-draft]').count()) === 3, 'and taken off again')
  await hostPage.getByTestId('announce').click()
  await scene(board, 'lineup')
  check((await board.getByTestId('board-lineup').locator('li').count()) === 3, 'announcing the pitchers puts them on the board, in order')
  await sleep(600); await shot(board, 'board-06-lineup'); await scene(phone, 'lineup'); await sleep(600); await shot(phone, 'phone-board-06-lineup')
  const lineup = (await rpc('board', { p_key: door })).lineup.map((v) => v.n)
  // the worst case for the board: eight pitchers, the two longest venture names among them, in different rows
  ;[L1, L2] = [...g.ventures].sort((a, b) => b.name.length - a.name.length).map((v) => v.n)
  const rest = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12].filter((n) => n !== L1 && n !== L2)
  await hostRpc('host_pitching', { p_ns: [L1, rest[0], rest[1], L2, ...rest.slice(2, 6)] })
  await board.getByTestId('board-lineup').locator('li').nth(7).waitFor({ timeout: 10000 })
  const room8 = await board.evaluate(() => { const rows = [...document.querySelectorAll('[data-testid="board-lineup"] li')]; const foot = document.querySelector('.b-foot').getBoundingClientRect(); return rows.every((r) => { const b = r.getBoundingClientRect(); return b.bottom <= foot.top && b.right <= innerWidth && b.top >= 0 }) })
  check(room8, 'eight pitchers, the most there can be, all fit on the board above the line under them')
  await sleep(600); await shot(board, 'board-06b-lineup-eight'); await phone.getByTestId('board-lineup').locator('li').nth(7).waitFor({ timeout: 10000 }); await sleep(600); await shot(phone, 'phone-board-06b-lineup-eight')
  await hostRpc('host_pitch', { p_n: L1, p_phase: 'pitch' })
  await board.getByTestId('board-pitch').waitFor({ timeout: 10000 }); await sleep(900); await shot(board, 'board-07b-pitch-longest-name')
  await phone.getByTestId('board-pitch').waitFor({ timeout: 10000 }); await sleep(600); await shot(phone, 'phone-board-07b-pitch-longest-name')
  await hostRpc('host_pitch', { p_n: L1, p_phase: 'off' })
  await hostRpc('host_round', { p_round: 3, p_action: 'reset' })   // that pitch clock opened the judges' money: back to not open for the real run below
  await hostRpc('host_pitching', { p_ns: lineup })
  await board.getByTestId('board-lineup').locator('li').nth(3).waitFor({ state: 'detached', timeout: 10000 })
  await sleep(2800)   // the host screen follows the announced list

  // ---------- the pitches: one gold button steps through them, and the judges' money opens with the first
  const step = async (label) => { await hostPage.locator('[data-testid="step"]', { hasText: label }).click(); await sleep(350) }
  check(/opens by itself/.test(await hostPage.getByTestId('judges-money-line').innerText()), 'before the first pitch the host screen says the judges\' money opens by itself')
  const early = await rpc('invest', { p_token: JUDGE, p_venture: lineup[1], p_amount: 3000000, p_reason: WHY })
  check(early.ok === false && early.code === 'not_open', 'before the first pitch a judge\'s money is refused', String(early.code))
  await step('First up')
  await board.getByTestId('board-pitch').waitFor({ timeout: 10000 })
  check((await board.getByTestId('board-pitch-clock').innerText()).trim() === '3:00', 'the first pitcher\'s card goes up with the clock waiting at 3:00')
  // the card says what the venture is: the sentence written for guests, or the builder's objective when that is short enough to read from a seat
  const want = (byN[lineup[0]].story?.line ?? '').replace(/\s+/g, ' ').trim() || (byN[lineup[0]].canvas?.lead?.text ?? '').trim() || ((byN[lineup[0]].objective ?? '').trim().length <= 200 ? (byN[lineup[0]].objective ?? '').replace(/\s+/g, ' ').trim() : '')
  const said = want ? (await board.getByTestId('board-pitch-objective').innerText()).replace(/\s+/g, ' ').trim() : ''
  check(said === want && (await board.getByTestId('board-pitch-objective').count()) === (want ? 1 : 0), 'the card says what the venture is in one readable line, never a long paragraph', want ? `${said.length} characters` : 'this venture has no short line yet, so the card shows none')
  check((await hostRpc('host_state')).rounds[2].opens_at === null, 'a card going up does not open the judges\' money')
  await sleep(700); await shot(board, 'board-07-pitch-up'); await shot(hostPage, 'host-8-on-stage')
  await step('Start the pitch')
  await board.getByText('The pitch', { exact: true }).waitFor({ timeout: 10000 })
  await hostPage.getByTestId('judges-money').getByText('Open', { exact: true }).waitFor()
  const jb = await rpc('invest', { p_token: JUDGE, p_venture: lineup[1], p_amount: 3000000, p_reason: WHY })
  check(jb.ok === true, 'starting the first pitch opens the judges\' money by itself, and a judge backs a venture that pitches', `$3M on venture ${lineup[1]}`)
  await sleep(900)
  check(/^2:5\d$/.test((await board.getByTestId('board-pitch-clock').innerText()).trim()), 'starting the pitch runs three minutes on the board')
  await shot(board, 'board-08-pitch-running'); await phone.getByTestId('board-pitch').waitFor({ timeout: 10000 }); await sleep(500); await shot(phone, 'phone-board-08-pitch'); await shot(hostPage, 'host-8b-pitching')
  await step('Start questions')
  await board.getByText('Judges’ questions').waitFor({ timeout: 10000 })
  check(true, 'the same button starts the judges\' questions, on a fresh three minutes')
  await hostRpc('host_pitch', { p_n: lineup[0], p_phase: 'questions', p_minutes: 0.03 })
  await board.getByTestId('board-pitch-clock').getByText('Time').waitFor({ timeout: 10000 })
  await sleep(1300); await shot(board, 'board-09-pitch-time')
  check(/over/.test(await board.getByTestId('board-pitch').innerText()), 'when the clock runs out the board says Time and counts how far over')
  await step('Next')
  await board.getByText(byN[lineup[1]].name).first().waitFor({ timeout: 10000 })
  check((await board.locator('.b-tag').innerText()).includes('Pitch 2 of 3'), 'then it brings up the second pitcher')
  await hostPage.getByTestId('pitch-off').click()
  await scene(board, 'lineup')
  await hostPage.locator(`[data-pitcher="${lineup[1]}"]`).getByRole('button', { name: 'Show card' }).click()
  await board.getByTestId('board-pitch').waitFor({ timeout: 10000 })
  check(true, 'the list can go back on the board mid-way, and any pitcher\'s card can be put up by hand')
  await step('Start the pitch'); await step('Start questions'); await step('Next'); await step('Start the pitch')
  check((await hostRpc('host_state')).rounds[2].open === true, 'later pitches leave the judges\' money open')
  await step('Start questions')
  await twice(hostPage.getByTestId('stage-card'), /Lock the judges/, 'Tap again to lock')
  await hostPage.getByTestId('judges-money').getByText('Locked', { exact: true }).waitFor()
  check((await hostPage.getByTestId('step').innerText()).trim() === 'Go to the awards', 'after the last pitch the same button locks the judges\' money (two taps), then leads to the awards')
  await shot(hostPage, 'host-8c-pitches-done')
  await hostPage.getByTestId('step').click()
  await hostPage.getByTestId('winner-search-cx').waitFor()

  // ---------- the reveal
  const cxCount = (await hostPage.getByTestId('cx-count').innerText()).replace(/\s+/g, ' ')
  check(/^3 votes in the app\./.test(cxCount) && cxCount.includes(`Leading: ${byN[5].name} 2, ${byN[3].name} 1`), 'the Awards tab shows the app\'s count for Best customer experience: how many voted and who leads', cxCount)
  const mate = (await hostRpc('host_state')).classmates?.[0]
  if (mate) {
    await hostPage.getByTestId('winner-search-spark').fill(mate.split(' ')[0])
    check(await hostPage.locator('[data-mate]').first().waitFor({ timeout: 8000 }).then(() => true, () => false), 'the Spark winner can be picked from the whole class, the student with no venture included')
  }
  await hostPage.getByTestId('winner-search-spark').fill('12')
  await hostPage.locator('[data-win="12"]').click()
  await hostPage.getByTestId('winners-spark').waitFor()
  await sleep(500)
  check(!SECRET.test(JSON.stringify(await rpc('board', { p_key: door }))), 'winners the host has entered stay off the board the room can load')
  await shot(hostPage, 'host-9-awards')
  await hostPage.getByTestId('awards-title').click()
  await scene(board, 'awards'); await board.getByTestId('board-podium').waitFor({ timeout: 10000 })
  // the wall of faces is asked for once, when the awards begin
  const wallGuide = await rpc('guide', { p_key: door })
  const wallWant = wallGuide.ventures.length + (wallGuide.classmates ?? []).length
  await board.waitForFunction((n) => document.querySelectorAll('[data-testid=board-podium] .aw-tile').length === n, wallWant, { timeout: 20000 }).catch(() => {})
  await sleep(1500); await shot(board, 'board-10-awards-title')
  const podium = await board.evaluate(() => ({ faces: document.querySelectorAll('[data-testid=board-podium] .aw-tile').length, prizes: document.querySelectorAll('.aw-prizes .aw-tab').length, winners: document.querySelectorAll('[data-testid=board-winner]').length, figures: document.querySelectorAll('[data-testid=board-figure]').length }))
  check(podium.faces === wallWant && wallWant >= 31 && podium.prizes === 3 && podium.winners === 0 && podium.figures === 0 && !(wallGuide.classmates ?? []).some((c) => /^sim-/.test(c.name)),
    'the awards open on the whole class: a face for every venture and every classmate without one, the three prizes as small tabs, no winner, no figure, no rehearsal person', JSON.stringify({ ...podium, wanted: wallWant }))
  await scene(phone, 'awards'); await sleep(900); await shot(phone, 'phone-board-10-awards-title')
  await hostPage.getByTestId('name-cx').click()
  await board.getByTestId('board-prize').waitFor({ timeout: 10000 }); await sleep(700); await shot(board, 'board-11-prize-named')
  check(!SECRET.test(JSON.stringify(await rpc('board', { p_key: door }))), 'naming a prize holds its winner back, on the screen and in what the database sends')
  await hostPage.getByTestId('reveal-cx').click()
  await board.getByTestId('board-reveal').waitFor({ timeout: 10000 })
  const cxFigure = await board.waitForFunction(() => document.querySelector('[data-testid=board-figure]')?.innerText.replace(/\s+/g, ' ').trim() === '2 votes', null, { timeout: 15000 }).then(() => true, () => false)
  check((await winnerOn(board)) === byN[5].builder && (await underOn(board)) === byN[5].name && cxFigure, 'Best customer experience: with no winner entered by hand, the reveal takes the winner from the app\'s count; the builder\'s name is large and the venture\'s name is under it', `${await winnerOn(board)} / ${(await board.getByTestId('board-figure').innerText().catch(() => '')).replace(/\s+/g, ' ')}`)
  await sleep(2400); await shot(board, 'board-12-cx'); await phone.getByTestId('board-reveal').waitFor({ timeout: 10000 }); await sleep(2400); await shot(phone, 'phone-board-12-cx')
  await hostPage.getByTestId('name-spark').click()
  await board.getByTestId('board-prize').waitFor({ timeout: 10000 })
  await hostPage.getByTestId('reveal-spark').click()
  await board.locator('.aw-words .aw-tab', { hasText: 'Most Spark points' }).waitFor({ timeout: 15000 })
  check((await winnerOn(board)) === byN[12].builder && (await underOn(board)) === byN[12].name, 'Most Spark points: the same order, the builder\'s name large and the venture\'s name under it', await winnerOn(board))
  await sleep(2400); await shot(board, 'board-13-spark')
  await hostPage.getByTestId('name-judgment').click()
  await board.locator('.aw-top .aw-tab', { hasText: 'Best AI Native Judgment' }).waitFor({ timeout: 10000 }); await board.getByTestId('board-prize').waitFor({ timeout: 10000 }); await sleep(900); await shot(board, 'board-14-judgment-named')
  // the two earlier prizes are out by now, so their winners are in what the board is sent: what must still be absent is any money figure
  check((await board.getByTestId('board-winner').count()) === 0 && (await board.getByTestId('board-figure').count()) === 0 && !/"(total|room|backers)"/.test(JSON.stringify(await rpc('board', { p_key: door }))),
    'while the top prize waits the board shows the class and no winner, no figure of any kind, and the database still sends no money figure')
  await hostPage.getByTestId('reveal-judgment').click()
  const lightsOut = await board.locator('[data-testid=board-awards][data-mode=cut]').waitFor({ timeout: 10000 }).then(() => true, () => false)
  await sleep(1500); await shot(board, 'board-14b-judgment-lights-out')
  const darkened = await board.evaluate(() => document.querySelectorAll('.aw-tile.out').length)
  check(lightsOut && darkened > 0, 'revealing the top prize first puts the lights out across the class', `${darkened} faces dark 1.5 seconds in`)
  await board.getByTestId('board-reveal').waitFor({ timeout: 15000 })
  await board.waitForFunction((want) => (document.querySelector('[data-testid=board-reveal] [data-testid=board-winner]')?.innerText ?? '').replace(/\s+/g, ' ').trim() === want, byN[lineup[1]].builder, { timeout: 15000 }).catch(() => {})
  const sizes = await board.evaluate(() => { const px = (sel) => parseFloat(getComputedStyle(document.querySelector(sel)).fontSize); return { winner: px('[data-testid=board-reveal] [data-testid=board-winner]'), prize: px('.aw-words .aw-tab') } })
  check((await winnerOn(board)) === byN[lineup[1]].builder && (await underOn(board)) === byN[lineup[1]].name && sizes.winner > sizes.prize * 1.5, 'then the winner takes the screen: the builder\'s name is the biggest thing on the board, the venture\'s name under it', JSON.stringify(sizes))
  const totals = (await hostRpc('host_totals')).ventures
  const sent = await rpc('board', { p_key: door })
  const won = sent.awards.prizes[2].winners
  check(totals[0].n === lineup[1] && won.length === 1 && won[0].n === lineup[1] && won[0].total === totals[0].total && (JSON.stringify(sent).match(/"total"/g) ?? []).length === 1,
    'Best AI Native Judgment: the most money, the room\'s and the judges\' together, and only the winner\'s total leaves the database', `venture ${won[0].n}: $${won[0].total.toLocaleString('en-US')} ($${won[0].room.toLocaleString('en-US')} room + $${won[0].judges.toLocaleString('en-US')} judges); the room alone had venture 3 ahead`)
  const figureWant = `$${won[0].total.toLocaleString('en-US')}`
  const figureOk = await board.waitForFunction((want) => (document.querySelector('[data-testid=board-figure]')?.innerText ?? '').replace(/\s+/g, ' ').trim() === want, figureWant, { timeout: 15000 }).then(() => true, () => false)
  const awardsWords = await board.getByTestId('board-awards').innerText()
  check(!/built by|builder of|builder credits/i.test(awardsWords), 'the awards say two names and a dollar amount: no "Built by", no "Builder of", no "builder credits"', awardsWords.replace(/\s+/g, ' ').slice(0, 160))
  check(figureOk, 'the one figure on the board is the winner\'s own total, the dollar amount alone, counted up to what the database sent', `${(await board.getByTestId('board-figure').innerText().catch(() => '')).replace(/\s+/g, ' ')} / wanted ${figureWant}`)
  await sleep(1200); await shot(board, 'board-15-judgment'); await phone.getByTestId('board-reveal').waitFor({ timeout: 15000 }); await sleep(2400); await shot(phone, 'phone-board-15-judgment'); await shot(hostPage, 'host-10-awards-out')
  await hostPage.getByTestId('awards-all').click()
  await board.getByTestId('board-all').waitFor({ timeout: 10000 })
  await sleep(1300); await shot(board, 'board-16-all'); await phone.getByTestId('board-all').waitFor({ timeout: 10000 }); await sleep(1300); await shot(phone, 'phone-board-16-all')
  check((await board.locator('[data-testid=board-all] [data-testid=board-winner]').count()) === 3, 'all three winners share one board for the photo')
  // the same two boards with the longest venture name as a winner
  await hostRpc('host_prize', { p_prize: 'cx', p_action: 'set', p_winners: [{ n: L1 }], p_detail: '14 tokens' })
  await hostRpc('host_prize', { p_prize: 'cx', p_action: 'reveal' })
  await board.getByTestId('board-reveal').waitFor({ timeout: 10000 }); await sleep(2400); await shot(board, 'board-12b-cx-longest-name')
  await phone.getByTestId('board-reveal').waitFor({ timeout: 10000 }); await sleep(2400); await shot(phone, 'phone-board-12b-cx-longest-name')
  await hostRpc('host_prize', { p_prize: null, p_action: 'all' })
  await board.getByTestId('board-all').waitFor({ timeout: 10000 }); await sleep(1400); await shot(board, 'board-16b-all-longest-name')
  await phone.getByTestId('board-all').waitFor({ timeout: 10000 }); await sleep(900); await shot(phone, 'phone-board-16b-all-longest-name')
  await tab(hostPage, 'money')
  await hostPage.getByTestId('count-list').locator('li').first().waitFor()
  await shot(hostPage, 'host-11-money')
  const holding = totals.filter((t) => t.total > 0).length
  const sum = (await hostPage.getByTestId('money-sum').innerText()).replace(/\s+/g, ' ')
  check((await hostPage.getByTestId('count-list').locator('li').count()) === holding && /placed in \d+ investments by \d+ people/.test(sum), 'the Money tab shows every venture that holds money, most first, and what is placed in all: one tap, on the host screen only', sum)
  const wide = await open({ viewport: { width: 1280, height: 800 } })
  await wide.goto(`${root}#/host/${host}`); await wide.getByTestId('host').waitFor(); await wide.getByTestId('practice-card').waitFor(); await shot(wide, 'laptop-host-1-start')
  await tab(wide, 'pitches'); await wide.getByTestId('pitchers-card').waitFor(); await shot(wide, 'laptop-host-2-pitches')
  check(tight.length === 0, 'every scene fits its frame, at projector size and on a phone', tight.join('; '))
  check(errors.length === 0, 'no errors in any browser', errors.slice(0, 3).join(' | '))
} catch (e) {
  check(false, 'the rehearsal ran to the end', String(e).slice(0, 300))
} finally {
  const wiped = await fresh()
  await hostRpc('host_picks', { p_ns: before.picks ?? [] })
  const after = await hostRpc('host_state')
  const count = await hostRpc('host_totals')
  const same = after.judges.length === before.judges.length && after.judges.every((j, i) => j.name === before.judges[i].name && j.present === before.judges[i].present)
  check(after.counts.bets === 0 && after.counts.students === before.counts.students && after.counts.guests === before.counts.guests && same && !after.ventures.some((v) => v.pitching) && !after.stage.scene && after.practice === null &&
    after.prizes.prizes.every((p) => p.status === 'hidden' && !p.winners.length) && after.rounds.every((r) => !r.opens_at) && count.ventures.every((v) => v.total === 0 && v.votes === 0) && (after.picks ?? []).join(',') === (before.picks ?? []).join(','),
    'cleared: no bets, no votes, no rehearsal people, nobody pitching, a fresh board, no prize entered, every round not started, the judges and her picks as they were', `${wiped.removed} rehearsal people removed`)
  await browser.close()
  local?.close()
}
const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length} of ${results.length} passed`)
process.exit(failed.length ? 1 : 0)
