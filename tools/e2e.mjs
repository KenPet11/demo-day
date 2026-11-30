// e2e.mjs <door-code> <host-key> <password> [base-url] [--link-only]: investing, end to end, in a real phone-size
// browser, in the default look. A rehearsal student, a guest and a rehearsal judge go through everything a person
// will do on the day, including leaving and coming back. Everything it makes is named "sim-" and is cleared at the end.
// --link-only runs it with the host's one setting ON (students come in only by their own link); without it, OFF.
// Either way the setting is put back as it was found.
import { chromium, devices } from 'playwright'
import { serve } from './serve.mjs'

const linkOnly = process.argv.includes('--link-only')
const [door, host, password, base] = process.argv.slice(2).filter((a) => !a.startsWith('--'))
if (!door || !host || !password) { console.error('usage: e2e.mjs <door-code> <host-key> <password> [base-url] [--link-only]'); process.exit(2) }
const U = 'https://iazhmaexqiumxxxkmtaz.supabase.co', K = 'sb_publishable_v7I28MFO2b9itCUNS5jynQ_TukYvsJY'
const rpc = async (name, body) => (await fetch(`${U}/rest/v1/rpc/${name}`, { method: 'POST', headers: { apikey: K, Authorization: `Bearer ${K}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json()
const hostRpc = (name, body = {}) => rpc(name, { p_host: host, ...body })
const local = base ? null : await serve(new URL('../dist/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
const root = base ?? local.url
const results = []
const check = (ok, what, detail = '') => { results.push({ ok, what, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? '  [' + detail + ']' : ''}`) }
const text = async (page, id) => (await page.getByTestId(id).innerText()).replace(/\s+/g, ' ').trim()
const keys = async (page, digits) => { for (const k of digits) await page.getByRole('button', { name: k, exact: true }).click() }
// How well a piece of text stands off what is painted behind it (1 = invisible, 21 = black on white). The colours
// are read from a painted pixel, so any colour notation works; every see-through layer under the text is blended in.
const contrast = (locator) => locator.evaluate((el) => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1
  const cx = cv.getContext('2d', { willReadFrequently: true })
  const rgba = (css) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = css; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255] }
  const chain = []
  for (let n = el; n; n = n.parentElement) chain.unshift(n)
  let bg = [255, 255, 255]
  for (const n of chain) {
    const c = rgba(getComputedStyle(n).backgroundColor)
    bg = bg.map((v, i) => v * (1 - c[3]) + c[i] * c[3])
  }
  const t = rgba(getComputedStyle(el).color)
  const fg = bg.map((v, i) => v * (1 - t[3]) + t[i] * t[3])
  const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
  const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x)
  return (a + 0.05) / (b + 0.05)
})

const g = await rpc('guide', { p_key: door })
const byN = Object.fromEntries(g.ventures.map((v) => [v.n, v]))
// a rehearsal student "at" venture 1 with a partner at venture 2: walks round two. And a rehearsal judge.
const STU = 'sim-student-e2e', JUDGE = 'sim-judge-e2e'
for (const r of [1, 2, 3]) await hostRpc('host_round', { p_round: r, p_action: 'reset' })
await hostRpc('host_wipe', { p_what: 'sim' })
await hostRpc('host_seed', { p: { people: [
  { token: STU, role: 'student', name: 'sim-Student Rehearsal', email: 'sim@example.edu', venture_code: byN[1].code, walk_round: 2, blocked_codes: [byN[1].code, byN[2].code] },
  { token: JUDGE, role: 'judge', name: 'sim-Judge Rehearsal', venture_code: null, walk_round: null },
] } })
await hostRpc('host_mark_sim', { p_tokens: [STU, JUDGE] })
const settingWas = (await hostRpc('host_link_only')).students_by_link === true
const settingNow = (await hostRpc('host_link_only', { p_on: linkOnly })).students_by_link
check(settingNow === linkOnly, linkOnly ? 'THIS RUN: the setting ON, students come in only by their own link' : 'THIS RUN: the setting OFF, a student can also pick or type their name (as the app ships)')

const browser = await chromium.launch()
const errors = []
const fresh = async (storageState) => {
  const ctx = await browser.newContext({ ...devices['iPhone 14'], storageState })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()) })
  return { ctx, page }
}
try {
  let ctx, page
  // ---------- the guide's head: her line and nothing longer, and "Last changed" with the day and time, no full stop
  {
    ;({ ctx, page } = await fresh())
    await page.goto(root); await page.getByLabel('Password').fill(password); await page.getByRole('button', { name: 'Open the guide' }).click()
    await page.getByTestId('just-looking').click({ timeout: 20000 }).catch(() => {})
    await page.getByTestId('ventures').locator('li').first().waitFor()
    const charge = await text(page, 'guide-charge'), changed = await text(page, 'last-changed'), all = (await page.locator('main').innerText()).replace(/\s+/g, ' ')
    check(charge === 'Fund the Builder who demonstrates the strongest AI judgment.' && /^\d+ Ventures\. 45 Days\.$/.test(await text(page, 'guide-head')), 'the guide\'s head says "N Ventures. 45 Days." and her line, word for word', charge)
    check(/^Last changed (Mon|Tue|Wed|Thu|Fri|Sat|Sun), [A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d\d [AP]M$/.test(changed), '"Last changed" gives the day and the time and ends with no full stop', changed)
    check(!/being updated|runs one whole job live/i.test(all), 'the note that profiles are being updated today is gone, and so is the longer sentence')
    await ctx.close()
  }
  // ---------- a personal link that is wrong: what happened and what to do; the code inside the door sign's QR still works if typed
  ;({ ctx, page } = await fresh())
  await page.goto(`${root}#/me/notarealtoken99`)
  const bad = await page.getByTestId('bad-link').innerText({ timeout: 10000 }).then((t) => t.replace(/\s+/g, ' '), () => '')
  check(/did not open/.test(bad) && /Ask Kendyl for your link/.test(bad) && /type the password/.test(bad) && !/code/i.test(bad), 'a personal link that does not open says so, and says what to do: ask for the link or type the password', bad)
  await page.getByLabel('Password').fill(door); await page.getByRole('button', { name: 'Open the guide' }).click()
  check(await page.getByLabel('Your full name').waitFor({ timeout: 8000 }).then(() => true, () => false), 'and the code inside the door sign still lets them in as a guest when typed')
  await ctx.close()

  // ---------- a student, by personal link, before anything is open
  ;({ ctx, page } = await fresh())
  await page.goto(`${root}#/me/${STU}`)
  await page.getByTestId('ventures').locator('li').first().waitFor()
  check(!page.url().includes(STU), 'a personal link opens the guide with no password and leaves the address bar')
  const yours = await page.getByTestId('yours').innerText({ timeout: 8000 }).then((t) => t.replace(/\s+/g, ' '), () => '')
  check(/Venture 01 is yours/.test(yours) && !/table/i.test(yours) && /demo in round one, and in round two you have \$1M/.test(yours), 'before anything opens, a student\'s first screen says their venture number, their round, and which round their $1M is for', yours)
  check(!/3:45|4:08/.test(await page.locator('body').innerText()), 'the guide prints no time for a round: the day\'s times may move')
  check((await text(page, 'wallet')) === '$1,000,000 left, for round two Up to $500K on one venture, $250K on each of the others', 'before anything opens, a strip under the top bar says what a student has left and the cap that applies to them', await text(page, 'wallet'))
  check(!/\btable \d/i.test(await page.locator('body').innerText()), 'the guide calls no venture\'s number a table number')
  await page.locator('[data-n="4"]').click()
  await page.getByText('Investing opens when round two starts.').waitFor()
  check((await text(page, 'wallet')).startsWith('$1,000,000 left, for round two') && /Voting opens when round one starts/.test(await text(page, 'cx-vote')), 'the same strip is on a venture\'s page, and the vote for Best customer experience says when it opens', await text(page, 'cx-vote'))
  check(!/3:45|4:08/.test(await page.locator('body').innerText()), 'a profile prints no time for its round either')
  check((await text(page, 'venture-number')) === '04' && /Round two/.test(await text(page, 'facts')) && !/\btable \d/i.test(await page.locator('body').innerText()), 'a profile gives the venture\'s number as a venture number, and its round as a designed strip', await text(page, 'facts'))
  check(!/venture canvas|job they run|Show the whole job/i.test(await page.locator('main').innerText()) && (await page.getByTestId('pitch-video').count()) <= 1, 'a profile has no "venture canvas", no job line, and one button to the pitch video')
  check((await page.getByTestId('back-it').count()) === 0, 'before the round there is no way to place a bet, and the bar says when it opens')
  await hostRpc('host_round', { p_round: 2, p_action: 'start', p_minutes: 22 })
  await page.getByTestId('back-it').waitFor({ timeout: 20000 })
  check(true, 'when the host starts the round the button appears by itself, within the refresh')
  await page.goBack()
  await page.getByTestId('live-head').waitFor()
  check((await text(page, 'live-head')).startsWith('$1,000,000 left in round two'), 'the guide switches to the live round and shows $1,000,000 to place', await text(page, 'live-head'))
  check((await page.getByTestId('wallet').count()) === 0, 'while the round is live the guide says what is left once, in its head: no strip repeats it there')
  check((await page.getByTestId('ventures').locator('li').count()) === g.ventures.filter((v) => v.round === 2).length, 'it lists the ventures demoing in the live round')
  // own venture, partner's venture, a venture in the round they demo
  await page.goto(`${root}#/venture/1`); await page.getByText('Your money goes to the others').waitFor()
  await page.goto(`${root}#/venture/2`); await page.getByText('Your money goes to the others').waitFor()
  check((await page.getByTestId('back-it').count()) === 0, 'own venture and partner\'s venture: no button, and it says why')
  await page.goto(`${root}#/venture/3`); await page.getByText('You demo in this round').waitFor()
  check((await page.getByTestId('back-it').count()) === 0, 'a venture in the round they demo: no button, and it says the money is for the other round')

  // ---------- the bet: amount rules, reason rule, then it lands
  await page.goto(`${root}#/venture/4`)
  await page.getByTestId('back-it').click()
  await page.getByTestId('invest').waitFor()
  check(/22:|21:/.test(await page.getByTestId('invest').innerText()), 'the countdown is on the invest screen')
  check((await text(page, 'purse')) === 'Your round two $1,000,000 left of $1M Up to $500K on one venture, $250K on each of the others' && (await text(page, 'amount-line')) === 'Up to $500,000 on this one',
    'a student always sees what is left in the round they walk and the rule in their own numbers: $1M, $500K on one, $250K on each of the others', await text(page, 'purse'))
  await keys(page, ['6', '0', '0', '000'])
  check((await text(page, 'amount-line')).includes('The most on one venture is $500,000') && await page.getByTestId('next').isDisabled(), 'over half the round: refused on the screen with the rule named', await text(page, 'amount-line'))
  for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Delete a digit' }).click()
  await page.getByRole('button', { name: /^Max/ }).click()
  check((await text(page, 'amount')) === '$500,000', 'Max fills half the round', await text(page, 'amount'))
  await page.getByTestId('next').click()
  await page.locator('[data-testid=invest] [data-testid=why]').fill('nice demo')
  check(await page.getByTestId('send').isDisabled(), 'a two-word reason cannot be sent')
  await page.locator('[data-testid=invest] [data-testid=why]').fill('Clear on cost and on where a person decides')
  check(/Saved the moment you send it/.test(await text(page, 'saved-note')), 'before sending, the screen says the bet is saved the moment it is sent')
  await page.getByTestId('followup').click()
  check(await page.getByTestId('send').isEnabled(), 'a student can ask to follow up without typing a contact (their email is on file)')
  await page.getByTestId('send').click()
  await page.getByTestId('done-title').waitFor()
  await page.getByTestId('invest').getByText('$500,000 left in round two').waitFor({ timeout: 20000 }).catch(() => {})   // the balance counts down to it
  check((await text(page, 'done-title')).includes('$500,000') && (await page.getByTestId('invest').innerText()).includes('$500,000 left in round two'), 'the bet lands: $500,000 in, $500,000 left', (await page.getByTestId('invest').innerText()).replace(/\s+/g, ' ').slice(0, 200))
  // one vote for Best customer experience, given on a venture's page
  {
    const v = await fresh()
    await v.page.goto(`${root}#/me/${STU}`)
    await v.page.getByTestId('ventures').locator('li').first().waitFor()
    await v.page.getByTestId('live-left').waitFor({ timeout: 15000 })
    check((await text(v.page, 'live-head')).startsWith('$500,000 left in round two') && (await v.page.getByTestId('wallet').count()) === 0, 'after a bet, the guide on a second phone says what is left, once', await text(v.page, 'live-head'))
    await v.page.goto(`${root}#/venture/4`)
    await v.page.getByTestId('cx-give').waitFor({ timeout: 15000 })
    check((await text(v.page, 'wallet')).startsWith('$500,000 left in round two'), 'and on the page of a venture the strip under the top bar says it', await text(v.page, 'wallet'))
    await v.page.getByTestId('cx-give').click(); await v.page.getByTestId('cx-here').waitFor({ timeout: 10000 })
    await v.page.goto(`${root}#/venture/6`)
    const elsewhere = await text(v.page, 'cx-vote')
    await v.page.getByTestId('cx-move').click(); await v.page.getByTestId('cx-here').waitFor({ timeout: 10000 })
    const votes = Object.fromEntries((await hostRpc('host_totals')).ventures.map((x) => [x.n, x.votes]))
    check(votes[6] === 1 && votes[4] === 0 && elsewhere.includes(byN[4].name), 'one vote for Best customer experience: given on a venture\'s page, moved with one tap that says so, never two at once', `venture 4: ${votes[4]}, venture 6: ${votes[6]}`)
    await v.page.goto(`${root}#/venture/1`); await v.page.getByTestId('cx-blocked').waitFor({ timeout: 10000 })
    check((await v.page.getByTestId('cx-give').count()) === 0 && (await rpc('cx_vote', { p_token: STU, p_venture: 1 })).code === 'own', 'no vote for your own venture or your partner\'s: the page says so and the database refuses')
    await v.page.goto(`${root}#/`); await v.page.getByTestId('ventures').locator('li').first().waitFor()
    check((await v.page.getByTestId('voted-chip').count()) === 1 && !/"votes"|"voted"/.test(JSON.stringify([await rpc('guide', { p_key: door }), await rpc('board', { p_key: door })])), 'the guide marks the venture that has your vote, and nobody but the host is sent a count')
    await v.ctx.close()
  }
  // saved the moment it is sent: the same phone closed and opened again, and a second phone by the same link, both show it
  check(/^Saved\. Close the app and it is still here$/.test(await text(page, 'saved')), 'the receipt says the bet is saved, and that closing the app loses nothing', await text(page, 'saved'))
  {
    const reopened = await fresh(await ctx.storageState())
    await reopened.page.goto(`${root}#/venture/4`)
    const stillThere = await reopened.page.getByText('You backed it with $500,000.').waitFor({ timeout: 15000 }).then(() => true, () => false)
    await reopened.ctx.close()
    const other = await fresh()
    await other.page.goto(`${root}#/me/${STU}`)
    await other.page.getByTestId('ventures').locator('li').first().waitFor()
    await other.page.goto(`${root}#/account`); await other.page.getByText('left of').first().waitFor()
    const elsewhere = (await other.page.locator('main').innerText()).replace(/\s+/g, ' ')
    await other.ctx.close()
    check(stillThere && elsewhere.includes('$500,000') && elsewhere.includes('Clear on cost and on where a person decides'), 'a bet that was sent survives closing the phone and coming back, and a second phone opened by the same link shows it too')
  }

  // ---------- leave in the middle of the next bet, come back
  await page.getByTestId('another').click()
  const chip = await contrast(page.getByText('You backed it with').first())
  check(chip >= 4.5, 'back on the guide, "You backed it with" can be read on the venture just backed', `contrast ${chip.toFixed(1)} to 1`)
  await page.locator('[data-n="6"]').click()
  await page.getByTestId('back-it').click()
  await keys(page, ['3', '0', '0', '000'])
  check((await text(page, 'amount-line')).includes('Your big bet is placed. The most on this one is $250,000'), 'second bet over a quarter: refused with the rule named', await text(page, 'amount-line'))
  await page.getByRole('button', { name: 'Delete a digit' }).click()   // 300,000 -> 30,000
  await page.getByTestId('next').click()
  await page.locator('[data-testid=invest] [data-testid=why]').fill('Half a thought before I got')
  const state = await ctx.storageState()
  await ctx.close()                                         // the phone locks, the tab is gone
  ;({ ctx, page } = await fresh(state))
  await page.goto(`${root}#/invest/6`)                       // they come back to where they were
  await page.getByTestId('invest').waitFor()
  await page.getByTestId('amount').waitFor()
  check((await text(page, 'amount')) === '$30,000', 'after closing the tab and coming back, the half-typed amount is still there', await text(page, 'amount'))
  await page.getByTestId('next').click()
  check((await page.locator('[data-testid=invest] [data-testid=why]').inputValue()) === 'Half a thought before I got', 'and so is the half-typed reason')
  await page.locator('[data-testid=invest] [data-testid=why]').fill('Half a thought before I got pulled away, now finished')
  await page.getByTestId('send').click()
  await page.getByTestId('done-title').waitFor()
  await page.getByRole('button', { name: 'My bets' }).click()
  await page.getByText('left of').first().waitFor()
  const acct = (await page.locator('main').innerText()).replace(/\s+/g, ' ')
  check(acct.includes('$500,000') && acct.includes('$30,000') && acct.includes('$470,000 left'), 'my bets shows both bets and $470,000 left', acct.slice(0, 140))
  check(!/total|rank|leader/i.test(acct), 'my bets shows no total and no placement of anyone')

  // ---------- change a bet, take one back
  await page.goto(`${root}#/venture/6`)
  await page.getByText('You backed it with $30,000').waitFor()
  await page.getByTestId('back-it').click()
  await page.getByRole('button', { name: /Take back my/ }).click()
  await page.getByTestId('done-title').waitFor()
  check((await text(page, 'done-title')).includes('Your money is back'), 'a bet can be taken back while the round is open', await text(page, 'done-title'))

  // ---------- the round locks while the invest screen is open
  await page.goto(`${root}#/venture/8`)
  await page.getByTestId('back-it').click()
  await keys(page, ['5', '0', '000'])
  await page.getByTestId('next').click()
  await page.locator('[data-testid=invest] [data-testid=why]').fill('Typed this just as the clock ran out')
  await hostRpc('host_round', { p_round: 2, p_action: 'stop' })
  await page.getByTestId('send').click({ force: true }).catch(() => {})
  await page.waitForTimeout(1500)
  const lockedText = (await page.getByTestId('invest').innerText()).replace(/\s+/g, ' ')
  check(/locked/i.test(lockedText) && !lockedText.includes('into '), 'a bet sent after the lock is refused and the screen says the round locked', lockedText.slice(0, 120))
  const me = await rpc('me', { p_token: STU })
  check(me.investments.length === 1 && me.investments[0].amount === 500000, 'the database holds exactly the one bet that was placed in time', JSON.stringify(me.investments.map((b) => [b.venture, b.amount])))
  check(me.cx.state === 'closed' && me.cx.vote === 6 && (await rpc('cx_vote', { p_token: STU, p_venture: 4 })).code === 'locked', 'when round two locks the vote closes with it, and the vote that was placed stands')
  await ctx.close()

  // ---------- a guest: the door sign, a name, a table card on a second browser
  await hostRpc('host_round', { p_round: 1, p_action: 'start', p_minutes: 22 })
  ;({ ctx, page } = await fresh())
  await page.goto(`${root}#/door/${door.toUpperCase()}`)
  await page.getByLabel('Your full name').fill('sim-Guest Rehearsal')
  await page.getByTestId('join').click()
  await page.getByTestId('live-head').waitFor()
  await page.getByTestId('live-left').waitFor({ timeout: 8000 }).catch(() => {})
  check((await text(page, 'live-head')).startsWith('$500,000 left in round one'), 'door sign (code in capitals) and a name: a guest with $500,000 for the round', await text(page, 'live-head'))
  check((await page.getByTestId('wallet').count()) === 0, 'a guest\'s guide says it once too while the round is live')
  await page.locator('[data-n="3"]').click(); await page.getByTestId('back-it').waitFor({ timeout: 15000 })
  check((await text(page, 'wallet')) === '$500,000 left in round one Up to $250K on one venture, $125K on each of the others', 'on a venture\'s page a guest\'s strip is in a guest\'s numbers', await text(page, 'wallet'))
  await page.getByTestId('back-it').click()
  check((await text(page, 'purse')) === 'Your round one $500,000 left of $500K Up to $250K on one venture, $125K on each of the others',
    'a guest sees their own numbers: $500K for the round, $250K on one, $125K on each of the others', await text(page, 'purse'))
  await page.getByRole('button', { name: '$125K' }).click(); await page.getByTestId('next').click()
  await page.locator('[data-testid=invest] [data-testid=why]').fill('Solved a real problem live')
  await page.getByTestId('followup').click()
  check(await page.getByTestId('send').isDisabled(), 'a guest asking to follow up must leave an email or phone')
  await page.getByTestId('contact').fill('617 555 0100')
  await page.getByTestId('send').click(); await page.getByTestId('done-title').waitFor()
  await ctx.close()
  ;({ ctx, page } = await fresh())                          // the same person scans a table card with another browser
  await page.goto(`${root}#/v/${byN[5].code}`)
  await page.getByTestId('back-it').click()
  await page.getByLabel('Your full name').fill('SIM-guest rehearsal')
  await page.getByTestId('join').click()
  await page.getByTestId('invest').waitFor()
  await page.getByTestId('amount-line').waitFor()
  check((await text(page, 'purse')).includes('$375,000 left of $500K'), 'a table card on a second browser plus the same name is the same account, and it carries on to the bet', await text(page, 'purse'))
  await ctx.close()

  // ---------- who can be a student: the host's one setting, off or on
  ;({ ctx, page } = await fresh())
  await page.goto(`${root}#/door/${door}`)
  await page.getByLabel('Your full name').waitFor()
  const studentTab = await page.getByRole('tab', { name: 'Student in the class' }).count()
  await page.getByLabel('Your full name').fill('sim-student rehearsal'); await page.getByTestId('join').click()
  if (!linkOnly) {
    check(studentTab === 1, 'setting off: the name screen offers "Student in the class"')
    await page.getByTestId('live-head').waitFor({ timeout: 10000 })
    await page.goto(`${root}#/account`); await page.getByText('left of').first().waitFor()
    const acct = (await page.locator('main').innerText()).replace(/\s+/g, ' ')
    check(acct.includes('sim-Student Rehearsal') && acct.includes('Clear on cost and on where a person decides'), 'setting off: a student\'s name typed at the door is that student, bets and all (as it was)', acct.slice(0, 120))
    const picked = await rpc('claim', { p_key: password, p_person: (await rpc('roster', { p_key: password })).people.find((p) => p.name === 'sim-Student Rehearsal')?.id })
    check(picked.token === STU, 'setting off: picked from the list with the password, the student\'s own link comes back (as it was)')
  } else {
    check(studentTab === 0, 'setting on: the name screen lists no students and offers no "Student in the class"')
    await page.getByTestId('as-guest').waitFor({ timeout: 10000 })
    const said = (await page.locator('[role="dialog"]').innerText()).replace(/\s+/g, ' ')
    check(/is a student in the class/.test(said) && /ask Kendyl for your link/.test(said), 'setting on: a student\'s name typed at the door is told so, and what to do', said.slice(0, 170))
    await page.getByTestId('as-guest').click()
    await page.getByTestId('live-left').waitFor({ timeout: 10000 })
    await page.goto(`${root}#/account`); await page.getByText('left of').first().waitFor()
    const acct = (await page.locator('main').innerText()).replace(/\s+/g, ' ')
    check(acct.includes('(guest)') && acct.includes('$500,000 left of $500,000') && !acct.includes('Clear on cost') && !acct.includes('$1,000,000'),
      'setting on: they carry on as a guest with $500,000 a round and see none of the student\'s bets', acct.slice(0, 150))
    await page.goto(`${root}#/venture/1`); await page.getByText('Your money goes to the others').waitFor({ timeout: 8000 }).catch(() => {})
    check((await page.getByTestId('back-it').count()) === 0, 'setting on: that guest still cannot back the student\'s own venture')
    const roster = await rpc('roster', { p_key: password })
    const picked = await rpc('claim', { p_key: door, p_person: '00000000-0000-0000-0000-000000000000' })
    check(roster.people.length === 0 && picked.code === 'link_only', 'setting on: asked directly, the database lists no students and hands out no student\'s link', `${roster.people.length} names, ${picked.code}`)
    const mine = await rpc('me', { p_token: STU })
    check(mine.ok && mine.person.role === 'student' && mine.investments.length === 1, 'setting on: the student\'s own link still opens the student\'s account, bet intact')
  }
  await ctx.close()

  // ---------- a judge: notes any time, money only on the pitches
  ;({ ctx, page } = await fresh())
  await page.goto(`${root}#/me/${JUDGE}`)
  await page.getByTestId('ventures').locator('li').first().waitFor()
  await page.getByTestId('live-head').waitFor({ timeout: 20000 })
  // the head first says only that the round is live; the judge's own line follows once their account has loaded
  await page.getByTestId('live-head').getByText(/for the pitches/).waitFor({ timeout: 10000 }).catch(() => {})
  const judgeHead = await text(page, 'live-head')
  check(/is for the pitches/.test(judgeHead) && !/You demo/.test(judgeHead), 'a judge at the fair is told their money is for the pitches, not that they demo', judgeHead)
  check((await text(page, 'wallet')) === '$5,000,000 left, for the pitches Any amount, on any venture that pitches', 'a judge\'s strip says their share and that it has no cap', await text(page, 'wallet'))
  await page.goto(`${root}#/venture/3`)
  await page.getByText('Your share opens with the pitches').waitFor()
  check((await page.getByText('not pitching').count()) === 0, 'before the pitchers are named, no profile tells a judge it is "not pitching"')
  await page.getByTestId('judge-note').fill('Sharp on what one run costs.')
  await page.getByTestId('save-note').click(); await page.getByText('Saved', { exact: true }).waitFor()
  check(true, 'a judge can leave a note at the fair and cannot place money there')
  await hostRpc('host_round', { p_round: 1, p_action: 'stop' })   // the break: no round is live when the pitchers are named
  await hostRpc('host_pitching', { p_ns: [3, 4] })
  await page.goto(`${root}#/`); await page.reload(); await page.getByRole('tab', { name: 'Pitching' }).waitFor({ timeout: 20000 })
  check(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), 'with the pitchers named, the four tabs fit a phone and the page does not slide sideways')
  await page.goto(`${root}#/venture/5`); await page.getByText('This one is not pitching').waitFor()
  await page.goto(`${root}#/venture/3`)
  await hostRpc('host_round', { p_round: 3, p_action: 'start', p_minutes: null })
  await page.reload(); await page.getByTestId('back-it').waitFor({ timeout: 20000 })
  await page.getByTestId('back-it').click()
  await page.getByRole('button', { name: /^Max/ }).click()
  const share = await text(page, 'amount')
  await page.getByTestId('next').click(); await page.locator('[data-testid=invest] [data-testid=why]').fill('The judgment I would fund'); await page.getByTestId('send').click()
  await page.getByTestId('done-title').waitFor()
  check(share === '$5,000,000', 'a judge has $5,000,000 however many judges there are (four real and one rehearsal here), and all of it can go on one pitch', share)
  await ctx.close()

  // ---------- a venture that takes feedback, not money (its builder audits the course)
  const quiet = g.ventures.find((v) => v.feedback_only)
  if (quiet) {
    ;({ ctx, page } = await fresh())
    await page.goto(`${root}#/me/${STU}`)
    await page.getByTestId('ventures').locator('li').first().waitFor()
    await page.goto(`${root}#/venture/${quiet.n}`)
    const box = (await page.getByTestId('feedback-box').innerText({ timeout: 8000 })).replace(/\s+/g, ' ')
    check(/is auditing the course, so .+ takes feedback, not money\./.test(box) && (await page.getByTestId('back-it').count()) === 0, 'that venture\'s page says it takes feedback, not money, and offers no way to place a bet', box.slice(0, 110))
    await page.getByTestId('feedback').fill('Clear demo')
    check(await page.getByTestId('send-feedback').isDisabled() && /Three words or more/.test(await page.getByTestId('feedback-state').innerText()), 'feedback takes three words or more, like a reason')
    await page.getByTestId('feedback').fill('Clear demo and a sharp ask')
    await page.getByTestId('send-feedback').click()
    await page.getByText('Sent to').waitFor({ timeout: 8000 })
    const refused = await rpc('invest', { p_token: STU, p_venture: quiet.n, p_amount: 1000, p_reason: 'three words here' })
    const kept = (await hostRpc('host_ledger')).notes.some((x) => x.venture === quiet.n && x.who === 'sim-Student Rehearsal' && x.body === 'Clear demo and a sharp ask')
    check(refused.code === 'feedback_only' && kept, 'the feedback is kept for the builder under the sender\'s name, and the database refuses money there')
    await page.goto(`${root}#/invest/${quiet.n}`)
    check(await page.getByTestId('feedback-box').waitFor({ timeout: 8000 }).then(() => true, () => false) && (await page.getByTestId('invest').count()) === 0, 'the address of its money pad leads back to its page')
    await ctx.close()
  }

  // ---------- starting over: this phone forgets who it is; the person and their bets stay on the server
  ;({ ctx, page } = await fresh())
  await page.goto(`${root}#/me/${STU}`)
  await page.getByTestId('ventures').locator('li').first().waitFor()
  const mineBefore = await rpc('me', { p_token: STU })
  await page.goto(`${root}#/account`)
  await page.getByTestId('start-over').click()
  check(/forgets sim-Student and goes back to the first screen\. Every bet already placed stays/.test((await page.getByTestId('start-over-ask').innerText()).replace(/\s+/g, ' ')), 'starting over asks first, and says what it does and what it leaves alone')
  await page.getByTestId('start-over-yes').click()
  await page.getByTestId('gate').waitFor({ timeout: 8000 })
  const kept = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('dd.') && k !== 'dd.host'))
  const mineAfter = await rpc('me', { p_token: STU })
  check(kept.length === 0 && mineAfter.ok === true && JSON.stringify(mineAfter.investments) === JSON.stringify(mineBefore.investments) && mineBefore.investments.length > 0,
    'after starting over the phone remembers nothing, and the person\'s account and bets are exactly as they were', `${mineAfter.investments?.length} bets still standing; left in the browser: ${kept.join(', ') || 'nothing'}`)
  await page.goto(`${root}#/me/${STU}`)
  await page.getByTestId('ventures').locator('li').first().waitFor()
  await page.goto(`${root}#/account`)
  check(await page.getByRole('heading', { name: 'sim-Student Rehearsal' }).waitFor({ timeout: 8000 }).then(() => true, () => false), 'their own link, opened afterwards in the same tab, is that person again')
  await page.getByTestId('start-over').click(); await page.getByTestId('start-over-yes').click()
  await page.getByTestId('gate').waitFor({ timeout: 8000 })
  await page.getByLabel('Password').fill(door); await page.getByRole('button', { name: 'Open the guide' }).click()
  check(await page.getByLabel('Your full name').waitFor({ timeout: 8000 }).then(() => true, () => false), 'after starting over, the door sign\'s code still leads to the name step')
  await page.getByTestId('just-looking').click()
  await page.getByTestId('guide-start-over').click()   // someone with no name yet finds the way out under the guide
  await page.getByTestId('start-over').click()   // nobody to forget: one tap
  await page.getByTestId('gate').waitFor({ timeout: 8000 })
  await page.getByLabel('Password').fill(password); await page.getByRole('button', { name: 'Open the guide' }).click()
  check(await page.getByLabel('Your full name').waitFor({ timeout: 8000 }).then(() => true, () => false), 'and so does the password')
  await ctx.close()

  // ---------- signed out, while a round is live and bets exist
  ;({ ctx, page } = await fresh())
  await page.goto(root)
  await page.getByLabel('Password').waitFor()
  const signedOut = await page.content()
  check(!/sim-|Rehearsal|\$\d{3},\d{3}/.test(signedOut), 'a signed-out browser sees the password screen and nothing else, even mid-round')
  const gateWords = (await page.getByTestId('gate').innerText()).replace(/\s+/g, ' ')
  check(/Password/.test(gateWords) && !/room code|in the room|\bcode\b/i.test(gateWords) && /Scan any table card and you are in/.test(gateWords), 'the first screen asks for a password and nothing else: no second code, in words or in a box', gateWords.slice(0, 140))
  check(!/[$]|million|yours/i.test(gateWords) && !/Learning Machine|first run/i.test(gateWords) && (gateWords.match(/Building AI Ventures/g) ?? []).length === 1, 'the first screen promises no money, and says Building AI Ventures once (no Learning Machine)', gateWords.slice(0, 140))
  await page.getByLabel('Password').fill(password); await page.getByRole('button', { name: 'Open the guide' }).click()
  await page.getByTestId('ventures').locator('li').first().waitFor()
  check(await page.getByLabel('Your full name').waitFor({ timeout: 8000 }).then(() => true, () => false), 'the one password, typed at the first screen, asks for a name, as the scanned door sign does')
  await page.getByTestId('just-looking').click()
  check(await page.getByLabel('Your full name').waitFor({ state: 'hidden', timeout: 8000 }).then(() => true, () => false), 'someone who only came to read can close the name step and read the guide')
  const getIn = await contrast(page.getByTestId('get-credits'))
  check(getIn >= 4.5 && (await text(page, 'get-credits')) === 'Get your builder credits' && (await page.getByText(/Get your \$1M|Start backing/).count()) === 0, 'the button for someone with no name yet says what it does, "Get your builder credits", and can be read', `contrast ${getIn.toFixed(1)} to 1`)
  await page.getByTestId('get-credits').click()
  const drawer = (await page.locator('[role="dialog"]').innerText()).replace(/\s+/g, ' ')
  check(/^Get your builder credits/.test(drawer) && /play money/.test(drawer) && /Get my builder credits/.test(drawer), 'it opens the name step under the same words, which says once that builder credits are play money', drawer.slice(0, 120))
  await page.getByTestId('just-looking').click()
  const withPw = (await page.locator('body').innerText()).replace(/\s+/g, ' ')
  check(!/backed it with|\$5,000,000|\$125K/.test(withPw), 'with only the password: the guide, and nobody\'s bets or totals')
  await ctx.close()
  ;({ ctx, page } = await fresh())                          // the code inside the door sign's QR, typed by hand, still works (nobody is asked to)
  await page.goto(root)
  await page.getByLabel('Password').fill(door.toUpperCase()); await page.getByRole('button', { name: 'Open the guide' }).click()
  check(await page.getByLabel('Your full name').waitFor({ timeout: 8000 }).then(() => true, () => false), 'the door sign\'s own code, typed by hand, still asks for a name')
  await ctx.close()
  ;({ ctx, page } = await fresh())                          // one venture's link from a note, opened in a tab that was somewhere else before
  await page.goto(`${root}#/venture/4`)
  await page.getByLabel('Password').fill(password); await page.getByRole('button', { name: 'Open the guide' }).click()
  await page.getByTestId('just-looking').click()
  await page.getByRole('button', { name: 'All ventures', exact: true }).click()
  check(await page.getByTestId('ventures').locator('li').first().waitFor({ timeout: 8000 }).then(() => true, () => false), '"All ventures" on a profile opened from a link goes to the guide, not back out of the app', page.url().split('#')[1] ?? page.url())
  await page.locator('[data-n="3"]').click(); await page.getByRole('button', { name: 'All ventures', exact: true }).click()   // the pitches are live here, so the list is the pitchers
  check(await page.getByTestId('ventures').locator('li').first().waitFor({ timeout: 8000 }).then(() => true, () => false) && (await page.evaluate(() => history.length)) <= 4, 'and from a profile opened inside the app it steps back to the guide where the person left it')
  await ctx.close()
  const totals = await hostRpc('host_totals')
  const t3 = totals.ventures.find((v) => v.n === 3)
  check(t3.room === 125000 && t3.judges === 5000000 && t3.total === 5125000, 'the host\'s private count has it right: venture 3 holds $125,000 from the room and $5,000,000 from a judge', JSON.stringify(t3))
} finally {
  await browser.close(); local?.close()
  await hostRpc('host_link_only', { p_on: settingWas })   // the setting goes back as it was found
  await hostRpc('host_pitching', { p_ns: [] })
  const wiped = await hostRpc('host_wipe', { p_what: 'sim' })
  for (const r of [1, 2, 3]) await hostRpc('host_round', { p_round: r, p_action: 'reset' })
  await hostRpc('host_stage', { p_scene: 'reset' })   // a started round put its clock on the room's board: back to the welcome
  const after = await hostRpc('host_totals')
  check(after.people.students === 32 && after.people.judges === 4 && after.people.voted === 0 && after.ventures.every((v) => v.total === 0 && !v.pitching), 'cleared: 32 students, 4 judges, no bets, no votes, nobody pitching', `${wiped.removed} rehearsal people removed`)
}
check(errors.length === 0, 'no page errors in any browser', errors.slice(0, 3).join(' | '))
const fails = results.filter((r) => !r.ok).length
console.log(fails ? `\nEND TO END FAILED: ${fails} of ${results.length}` : `\nEND TO END PASSED: ${results.length} checks`)
process.exit(fails ? 1 : 0)
