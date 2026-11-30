// sim.mjs <door-code> <host-key> [people=80]: the room, simulated. N guests come in through the door at once and
// invest the way a room does: several bets each, changes of mind, double taps, two bets fired at the same instant,
// and attempts that break each rule. Then the checks: nobody ended over their money or their caps, every refusal
// was the right one, the host's count adds up, the lock holds. Everything it makes is named "sim-" and is cleared.
const [door, host, nArg] = process.argv.slice(2)
if (!door || !host) { console.error('usage: sim.mjs <door-code> <host-key> [people]'); process.exit(2) }
const N = Number(nArg ?? 80)
const U = 'https://iazhmaexqiumxxxkmtaz.supabase.co', K = 'sb_publishable_v7I28MFO2b9itCUNS5jynQ_TukYvsJY'
const lat = {}, transport = []
async function rpc(name, body) {
  const t0 = performance.now()
  try {
    const res = await fetch(`${U}/rest/v1/rpc/${name}`, { method: 'POST', headers: { apikey: K, Authorization: `Bearer ${K}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const ms = performance.now() - t0
    ;(lat[name] ??= []).push(ms)
    if (!res.ok) { transport.push(`${name}: HTTP ${res.status} ${(await res.text()).slice(0, 120)}`); return { ok: false, code: 'http' } }
    return await res.json()
  } catch (e) { transport.push(`${name}: ${String(e).slice(0, 120)}`); return { ok: false, code: 'network' } }
}
const hostRpc = (name, body) => rpc(name, { p_host: host, ...body })
const code = (r) => (r?.ok ? 'ok' : r?.code)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const rand = (n) => Math.floor(Math.random() * n)
const pick = (arr, k) => [...arr].sort(() => Math.random() - 0.5).slice(0, k)
const WHY = ['clear cost story today', 'the person stays where judgment matters', 'ran it live and it held', 'knows what one run is worth', 'best kill switch I saw']
const checks = []
const check = (ok, what, detail = '') => { checks.push({ ok, what, detail }); if (!ok) console.log('FAIL', what, detail) }
let expectedWrong = 0, expected = 0
const expectCode = (r, want, what) => { expected++; if (code(r) !== want) { expectedWrong++; console.log('UNEXPECTED', what, 'wanted', want, 'got', code(r), r?.message ?? '') } }
const bet = (token, venture, amount, reason = WHY[rand(WHY.length)], followup = false, contact = null) =>
  rpc('invest', { p_token: token, p_venture: venture, p_amount: amount, p_reason: reason, p_followup: followup, p_contact: contact })

const t00 = performance.now()
for (const r of [1, 2, 3]) await hostRpc('host_round', { p_round: r, p_action: 'reset' })
await hostRpc('host_wipe', { p_what: 'sim' })
const before = await hostRpc('host_totals', {})
const g = await rpc('guide', { p_key: door })
check(g.ok && g.ventures.length >= 30, 'the door code opens the guide', `${g.ventures?.length} ventures`)
// a venture that takes feedback, not money, is not one the simulated room can back
const R1 = g.ventures.filter((v) => v.round === 1 && !v.feedback_only).map((v) => v.n), R2 = g.ventures.filter((v) => v.round === 2 && !v.feedback_only).map((v) => v.n)

// one early bird, before the round
const early = await rpc('join', { p_key: door, p_name: 'sim-early bird' })
expectCode(await bet(early.token, R1[0], 1000), 'not_open', 'a bet before the round')

await hostRpc('host_round', { p_round: 1, p_action: 'start', p_minutes: 22 })
const people = []
async function person(i) {
  const me = { i, name: `sim-${String(i).padStart(3, '0')}`, placed: new Map() }
  await sleep(rand(1500))                                   // the room does not tap in the same millisecond, but nearly
  const j = await rpc('join', { p_key: door, p_name: me.name })
  if (!j.ok) { check(false, 'join', me.name + ' ' + code(j)); return me }
  me.token = j.token
  await Promise.all([rpc('guide', { p_key: me.token }), rpc('me', { p_token: me.token })])
  const mine = pick(R1, 3 + rand(3))
  // the plan: one big bet (up to half = $250K), the rest up to a quarter, never more than $500K in all
  const big = 130_000 + rand(121) * 1000
  let left = 500_000 - big
  me.plan = [[mine[0], big]]
  for (const v of mine.slice(1)) { const a = Math.min(left, 20_000 + rand(106) * 1000); if (a > 0) { me.plan.push([v, a]); left -= a } }
  for (const [v, a] of me.plan) {
    await sleep(rand(400))
    expectCode(await bet(me.token, v, a, WHY[rand(WHY.length)], i % 7 === 0, i % 7 === 0 ? `sim${i}@example.com` : null), 'ok', `${me.name} planned bet`)
    me.placed.set(v, a)
  }
  const spare = R1.filter((v) => !me.placed.has(v))
  switch (i % 6) {
    case 0: {                                                // a double tap: the same bet, twice, at once
      const [v, a] = me.plan[1] ?? me.plan[0]
      const [a1, a2] = await Promise.all([bet(me.token, v, a), bet(me.token, v, a)])
      expectCode(a1, 'ok', 'double tap 1'); expectCode(a2, 'ok', 'double tap 2'); break
    }
    case 1: {                                                // two bets at the same instant that cannot both fit
      const spent = [...me.placed.values()].reduce((s, x) => s + x, 0); const room = 500_000 - spent
      const a = Math.min(125_000, Math.floor(room * 0.75))
      if (a > 0 && spare.length >= 2) {
        const [x, y] = await Promise.all([bet(me.token, spare[0], a), bet(me.token, spare[1], a)])
        const oks = [x, y].filter((r) => r.ok).length
        expected += 2
        if (2 * a > room) { if (oks !== 1) { expectedWrong++; console.log('UNEXPECTED race: both or neither went through', code(x), code(y)) } }
        else if (oks !== 2) { expectedWrong++; console.log('UNEXPECTED race: both fit but', code(x), code(y)) }
        if (x.ok) me.placed.set(spare[0], a); if (y.ok) me.placed.set(spare[1], a)
      }
      break
    }
    case 2: {                                                // every rule, broken on purpose
      // the database checks what is left first, then the caps: so the right refusal depends on what this person has left
      const spent = [...me.placed.values()].reduce((s, x) => s + x, 0), room = 500_000 - spent
      expectCode(await bet(me.token, spare[0], 250_001), room < 250_001 ? 'over' : 'cap_half', 'more than half')
      if (room >= 125_001) expectCode(await bet(me.token, spare[0], 125_001), 'cap_quarter', 'second bet over a quarter')
      expectCode(await bet(me.token, spare[0], 1000, 'nice demo'), 'reason', 'two-word reason')
      expectCode(await bet(me.token, spare[0], 1000, WHY[0], true, null), 'contact', 'follow-up with no contact')
      expectCode(await bet(me.token, 999, 1000), 'no_venture', 'no such venture')
      expectCode(await bet(me.token, spare[0], 600_000), 'over', 'more than the round'); break
    }
    case 3: {                                                // a change of mind: lower one, take one back
      const [v, a] = me.plan[0]
      expectCode(await bet(me.token, v, a - 50_000), 'ok', 'lower a bet'); me.placed.set(v, a - 50_000)
      if (me.plan[1]) { expectCode(await bet(me.token, me.plan[1][0], 0), 'ok', 'take a bet back'); me.placed.delete(me.plan[1][0]) }
      break
    }
    case 4: {                                                // leaves, comes back on another browser by typing the same name
      const again = await rpc('join', { p_key: door, p_name: me.name.toUpperCase() })
      expected++; if (again.token !== me.token) { expectedWrong++; console.log('UNEXPECTED: the same name got a different account') }
      break
    }
    default: break
  }
  me.account = await rpc('me', { p_token: me.token })
  return me
}
const tRoom = performance.now()
people.push(...(await Promise.all(Array.from({ length: N }, (_, i) => person(i + 1)))))
const roomMs = performance.now() - tRoom

// what each person ended with, against what the rules allow and against what they did
let bad = 0
for (const p of people) {
  const a = p.account
  if (!a?.ok) { bad++; continue }
  const r1 = a.rounds.find((r) => r.round === 1), bets = a.investments.filter((b) => b.round === 1)
  const sum = bets.reduce((s, b) => s + b.amount, 0)
  const mineSum = [...p.placed.values()].reduce((s, x) => s + x, 0)
  const ok = sum <= 500_000 && Math.max(0, ...bets.map((b) => b.amount)) <= 250_000 && bets.filter((b) => b.amount > 125_000).length <= 1 &&
    new Set(bets.map((b) => b.venture)).size === bets.length && r1.spent === sum && r1.left === 500_000 - sum && sum === mineSum && bets.length === p.placed.size
  if (!ok) { bad++; console.log('BAD ACCOUNT', p.name, { sum, mineSum, bets: bets.map((b) => [b.venture, b.amount]), placed: [...p.placed] }) }
}
check(bad === 0, `all ${people.length} accounts end inside the rules and match what each person did`, `${bad} bad`)
const ledger = await hostRpc('host_ledger', {}), totals = await hostRpc('host_totals', {})
const ledgerSum = ledger.bets.reduce((s, b) => s + b.amount, 0), totalSum = totals.ventures.reduce((s, v) => s + v.total, 0)
const mySum = people.reduce((s, p) => s + [...p.placed.values()].reduce((x, y) => x + y, 0), 0)
check(ledgerSum === totalSum && ledgerSum === mySum, "the host's count, the ledger and what people placed agree", `${totalSum} / ${ledgerSum} / ${mySum}`)
check(ledger.bets.every((b) => b.reason && b.who), 'every bet in the ledger has a name and a reason')
check(ledger.guests.filter((x) => x.name.startsWith('sim-')).length === N + 1, 'the list of who came has every guest once', `${ledger.guests.filter((x) => x.name.startsWith('sim-')).length}`)

// round two: separate money, and round one locks while two is open
await hostRpc('host_round', { p_round: 2, p_action: 'start', p_minutes: 22 })
const r2 = await Promise.all(people.slice(0, 40).map(async (p) => { await sleep(rand(600)); return bet(p.token, R2[rand(R2.length)], 100_000) }))
check(r2.every((r) => r.ok), 'round two takes bets from separate money while round one is still open', `${r2.filter((r) => r.ok).length} of 40`)
await hostRpc('host_round', { p_round: 1, p_action: 'stop' })
const afterLock = await Promise.all(people.slice(0, 40).map((p) => bet(p.token, R1[rand(R1.length)], 1000)))
check(afterLock.every((r) => code(r) === 'locked'), 'after the host stops round one, 40 bets at once are all refused', [...new Set(afterLock.map(code))].join(','))
const stillTwo = await bet(people[41].token, R2[0], 50_000)
check(stillTwo.ok, 'round two is still open after round one locks')
const ledger2 = await hostRpc('host_ledger', {})
check(ledger2.bets.filter((b) => b.round === 1).reduce((s, b) => s + b.amount, 0) === ledgerSum, 'round one money did not move after the lock')

// the countdown itself: a 3-second round locks with nobody tapping anything
await hostRpc('host_round', { p_round: 2, p_action: 'start', p_minutes: 0.05 })
const inTime = await bet(people[50].token, R2[1], 10_000)
await sleep(4000)
const late = await bet(people[51].token, R2[1], 10_000)
check(inTime.ok && code(late) === 'locked', 'a bet lands inside the countdown and is refused after zero, with no host tap', `${code(inTime)} then ${code(late)}`)

// clean up, and prove it
const wiped = await hostRpc('host_wipe', { p_what: 'sim' })
for (const r of [1, 2, 3]) await hostRpc('host_round', { p_round: r, p_action: 'reset' })
await hostRpc('host_stage', { p_scene: 'reset' })   // a started round put its clock on the room's board: back to the welcome
const after = await hostRpc('host_totals', {})
check(JSON.stringify(after.people) === JSON.stringify(before.people) && after.ventures.every((v) => v.total === 0), 'cleared: the same people as before and no bets left', `${wiped.removed} simulated people removed`)

const pct = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return Math.round(s[Math.min(s.length - 1, Math.floor(s.length * p))]) }
console.log(`\n${N} simulated people, ${Object.values(lat).reduce((s, a) => s + a.length, 0)} calls, the room's burst took ${(roomMs / 1000).toFixed(1)} s, whole run ${((performance.now() - t00) / 1000).toFixed(1)} s`)
for (const [name, arr] of Object.entries(lat)) console.log(`  ${name.padEnd(12)} ${String(arr.length).padStart(5)} calls   median ${pct(arr, 0.5)} ms   95th ${pct(arr, 0.95)} ms   slowest ${Math.round(Math.max(...arr))} ms`)
check(transport.length === 0, 'no call failed to reach the database or came back as an error page', transport.slice(0, 3).join(' | '))
check(expectedWrong === 0, `all ${expected} answers were the expected ones (accepted when allowed, the right refusal when not)`, `${expectedWrong} wrong`)
const fails = checks.filter((c) => !c.ok).length
console.log('')
for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.what}${c.detail ? '  [' + c.detail + ']' : ''}`)
console.log(fails ? `\nSIMULATION FAILED: ${fails} check(s)` : `\nSIMULATION PASSED: ${checks.length} checks`)
process.exit(fails ? 1 : 0)
