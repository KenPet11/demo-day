import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Ctx, type Store } from '@/app/store'
import { hostApi, serverNow, type Account, type Bet, type Guide } from '@/lib/api'
import { hostSession } from '@/lib/host'
import { go } from '@/lib/router'

// The kickoff practice bet. The host's phone runs the app exactly as a guest's does: the same guide, the same
// pad, the same reason box. Only the money is different: it is practice money, kept in this browser, and the one
// bet that reaches the database goes to the board's practice slot, never to the real bets.
const PURSE = 500_000
const MINUTES = 22

export function PracticeProvider({ children }: { children: ReactNode }) {
  const hostKey = hostSession.key ?? ''
  const [guide, setGuide] = useState<Guide | null>(null)
  const [bets, setBets] = useState<Bet[]>([])
  const [offline, setOffline] = useState(false)
  const [started] = useState(() => serverNow())

  const load = useCallback(async () => {
    const g = await hostApi.guide(hostKey)
    if (g.ok) { setGuide(g); setOffline(false) } else setOffline(true)
  }, [hostKey])
  useEffect(() => { void load() }, [load])

  const account = useMemo<Account>(() => {
    const opens = new Date(started).toISOString()
    const closes = new Date(started + MINUTES * 60_000).toISOString()
    const spent = (r: number) => bets.filter((b) => b.round === r).reduce((s, b) => s + b.amount, 0)
    return {
      ok: true, now: new Date(serverNow()).toISOString(),
      person: { name: 'Kendyl', role: 'guest', venture: null, walk_round: null, has_email: true },
      rounds: [
        ...[1, 2].map((r) => ({ round: r, label: r === 1 ? 'Round one' : 'Round two', opens_at: opens, closes_at: closes, open: true, money: PURSE, spent: spent(r), left: PURSE - spent(r), top_cap: PURSE / 2, other_cap: PURSE / 4 })),
        { round: 3, label: 'Pitches', opens_at: null, closes_at: null, open: false, money: 0, spent: 0, left: 0, top_cap: 0, other_cap: 0 },
      ],
      investments: bets, blocked: [], notes: [],
    }
  }, [bets, started])

  const invest = useCallback<Store['invest']>(async (venture, amount, reason) => {
    const v = guide?.ventures.find((x) => x.n === venture)
    if (!v) return { ok: false, code: 'no_venture', message: "That venture isn't on the floor." }
    const r = amount > 0 ? await hostApi.practice(hostKey, 'bet', { venture, amount, reason, who: 'Kendyl' }) : await hostApi.practice(hostKey, 'clear')
    if (!r.ok) return r
    const next: Bet[] = [...bets.filter((b) => b.venture !== venture), ...(amount > 0 ? [{ venture, round: v.round, amount, reason, followup: false, contact: null, at: new Date().toISOString() }] : [])]
    setBets(next)
    const spent = (rn: number) => next.filter((b) => b.round === rn).reduce((s, b) => s + b.amount, 0)
    return { ...account, investments: next, rounds: account.rounds.map((x) => (x.round === 3 ? x : { ...x, spent: spent(x.round), left: PURSE - spent(x.round) })) }
  }, [account, bets, guide, hostKey])

  const value = useMemo<Store>(() => ({
    phase: guide ? 'ready' : 'boot', kind: 'person', token: 'practice', guide, account: guide ? account : null, offline, sparkOut: false, badLink: false, whoOpen: false,
    askWho: () => {}, unlock: async () => null, identify: async () => {}, refresh: load, invest,
    note: async () => ({ ok: false as const, code: 'judges_only', message: 'Notes are for judges.' }),
    vote: async () => ({ ok: false as const, code: 'practice', message: 'No voting in practice.' }), forget: () => {}, startOver: () => {},
  }), [guide, account, offline, load, invest])

  // a strip above everything says this is practice; the app's own bars sit below it (index.css, html.practice)
  useEffect(() => {
    document.documentElement.classList.add('practice')
    return () => document.documentElement.classList.remove('practice')
  }, [])

  return (
    <Ctx.Provider value={value}>
      <div className="fixed inset-x-0 top-0 z-[60] flex h-10 items-center justify-between gap-3 bg-ink px-4 text-bg" data-testid="practice-strip">
        <span className="truncate text-small font-semibold">Practice. Nothing here counts.</span>
        <button onClick={() => { hostSession.practice = false; go('host') }} data-testid="practice-chip"
          className="shrink-0 rounded-pill border border-bg/40 px-3 py-1 text-small font-semibold">Return to host</button>
      </div>
      {children}
    </Ctx.Provider>
  )
}
