import { useLayoutEffect, useRef } from 'react'
import { useStore } from '@/app/store'
import { LiveDot, Mark, useNow } from '@/components/bits'
import type { Account, AccountRound } from '@/lib/api'
import { clock, roundWord, usd, usdShort } from '@/lib/format'
import { go, useRoute } from '@/lib/router'

/** What is live right now: an open round and its countdown, or nothing. */
export function useLiveRound() {
  const { guide, account } = useStore()
  const now = useNow()
  const rounds = account?.rounds ?? guide?.rounds ?? []
  const open = rounds.find((r) => r.opens_at && Date.parse(r.opens_at) <= now && (!r.closes_at || Date.parse(r.closes_at) > now))
  const msLeft = open?.closes_at ? Date.parse(open.closes_at) - now : null
  return { open, msLeft, rounds, now }
}

/** What this person has left to spend, wherever they are in the app, in their own numbers and with the cap that
 *  applies to them. Every figure is the database's (the account it sent): a guest's round is not a student's, and
 *  a judge's share has no cap. Null for someone with no account, or who holds no money. */
export function wallet(account: Account | null, liveRound: number | null, now: number): { amount: string; what: string; amount2?: string; what2?: string; rule: string | null; live?: boolean } | null {
  if (!account) return null
  const judge = account.person.role === 'judge'
  const mine = account.rounds.filter((r) => r.money > 0)
  if (mine.length === 0) return null
  const rule = (r: AccountRound) => (judge ? 'Any amount, on any venture that pitches' : `Up to ${usdShort(r.top_cap)} on one venture, ${usdShort(r.other_cap)} on each of the others`)
  const locked = (r: AccountRound) => !!r.closes_at && Date.parse(r.closes_at) <= now
  const live = liveRound ? mine.find((r) => r.round === liveRound) : null
  if (live) return { amount: usd(live.left), what: judge ? 'left of your share' : `left in round ${roundWord(live.round)}`, rule: rule(live), live: true }
  const ahead = mine.filter((r) => !locked(r))
  if (ahead.length === 0) {
    const placed = mine.reduce((s, r) => s + r.spent, 0)
    return { amount: usd(placed), what: 'placed. Investing is closed', rule: null }
  }
  if (judge) return { amount: usd(ahead[0].left), what: 'left, for the pitches', rule: rule(ahead[0]) }
  if (ahead.length === 1) return { amount: usd(ahead[0].left), what: `left, for round ${roundWord(ahead[0].round)}`, rule: rule(ahead[0]) }
  return { amount: usd(ahead[0].left), what: `for round ${roundWord(ahead[0].round)} and`, amount2: usd(ahead[1].left), what2: `for round ${roundWord(ahead[1].round)}`, rule: rule(ahead[0]) }
}

export function TopBar() {
  const { account, token, askWho } = useStore()
  const { open, msLeft, now } = useLiveRound()
  const route = useRoute()
  const onGuide = route.name !== 'venture' && route.name !== 'invest' && route.name !== 'account'
  const mine = wallet(account, open?.round ?? null, now)
  // on the guide, while a round this person holds money in is live, the guide's head says the same figure: say it once
  const w = mine && !(onGuide && mine.live) ? mine : null
  // anyone the app does not know yet can say who they are, whichever way they came in
  const showSetup = !token
  // the bars that stick under this one (the guide's filter) sit exactly below it, whatever its height is right now
  const ref = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const set = () => document.documentElement.style.setProperty('--bar-h', `${el.offsetHeight + (document.documentElement.classList.contains('practice') ? 40 : 0)}px`)
    set()
    const ro = new ResizeObserver(set)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  return (
    <header ref={ref} className="sticky top-0 z-30 border-b border-line bg-bg">
      <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-3 px-4">
        <button onClick={() => go('')} className="flex items-center gap-2.5" aria-label="Demo Day, all ventures">
          <Mark className="size-7" />
          <span className="text-lead font-semibold tracking-tight">Demo Day</span>
        </button>
        {account ? (
          <button onClick={() => go('account')} className="flex items-center gap-2 rounded-pill border border-line-strong bg-surface py-1.5 pl-3 pr-3.5 text-small" data-testid="me">
            <span className="max-w-[9rem] truncate text-ink-soft">{account.person.name.split(' ')[0]}</span>
          </button>
        ) : showSetup ? (
          <button onClick={() => askWho(true)} className="rounded-pill bg-cta px-3.5 py-1.5 text-small font-semibold text-cta-ink active:bg-cta-press" data-testid="get-credits">
            Get your builder credits
          </button>
        ) : null}
      </div>
      {open && (
        <div className="border-t border-line bg-surface">
          <div className="mx-auto flex h-9 w-full max-w-5xl items-center justify-between px-4 text-small">
            <span className="flex items-center gap-2 text-ink-soft"><LiveDot />{open.round === 3 ? 'Pitches are live' : `Round ${roundWord(open.round)} is live`}</span>
            {msLeft !== null && <span className="num font-semibold text-ink" aria-live="off">{clock(msLeft)} left</span>}
          </div>
        </div>
      )}
      {/* what you have left, on every screen (her word, 2026-11-30: "how do they know how much money they have left") */}
      {w && (
        <button onClick={() => go('account')} className="block w-full border-t border-line bg-surface text-left" data-testid="wallet" aria-label="Your builder credits. Open your account">
          <span className="mx-auto flex w-full max-w-5xl flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-4 py-2">
            <span className="text-small text-ink"><span className="num font-semibold text-money">{w.amount}</span> {w.what}{w.amount2 && <> <span className="num font-semibold text-money">{w.amount2}</span> {w.what2}</>}</span>
            {w.rule && <span className="text-micro text-ink-muted">{w.rule}</span>}
          </span>
        </button>
      )}
    </header>
  )
}
