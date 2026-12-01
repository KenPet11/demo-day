import { SquareArrowOutUpRight } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '@/app/store'
import { Face } from '@/components/bits'
import { useLiveRound } from '@/components/TopBar'
import type { Venture } from '@/lib/api'
import { fold, pad2, roundWord, usd, usdShort } from '@/lib/format'
import { go } from '@/lib/router'
import { cn } from '@/lib/utils'

type Filter = 0 | 1 | 2 | 3

/** A card's one sentence: the summary written for guests; until a venture has one, what was loaded before it. */
const sentence = (v: Venture) => v.story?.line || v.canvas?.lead?.text || v.objective || null

/** A venture's objective on its card: whole when it fits in three lines; when it does not, "Show more" opens it in place.
 *  Never a sentence that ends in dots with no way to read the rest (her word, 2026-11-30). */
function Objective({ text, onOpen }: { text: string; onOpen: () => void }) {
  const ref = useRef<HTMLParagraphElement>(null)
  const [open, setOpen] = useState(false)
  const [cut, setCut] = useState(false)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || open) return
    // "Show more" only when it would open two lines or more: hiding three words behind a button helps nobody
    const check = () => {
      el.style.webkitLineClamp = 'unset'; el.style.display = 'block'
      const lines = Math.round(el.scrollHeight / parseFloat(getComputedStyle(el).lineHeight))
      el.style.webkitLineClamp = ''; el.style.display = ''
      setCut(lines > 4)
    }
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => ro.disconnect()
  }, [text, open])
  return (
    <div className="pb-4 pl-[3.625rem]">
      <p ref={ref} onClick={onOpen} className={cn('cursor-pointer text-small leading-relaxed text-ink-muted [overflow-wrap:anywhere]', cut && !open && 'line-clamp-3')} data-testid="card-objective">{text}</p>
      {(cut || open) && <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="mt-1 py-1 text-small font-medium text-money" data-testid="show-more">{open ? 'Show less' : 'Show more'}</button>}
    </div>
  )
}

export function GuideScreen() {
  const { guide, account, offline } = useStore()
  const [filter, setFilter] = useState<Filter>(0)
  const [q, setQ] = useState('')
  const ventures = guide?.ventures ?? []
  const { open } = useLiveRound()
  const judge = account?.person.role === 'judge'
  const anyPitching = ventures.some((v) => v.pitching)
  const liveRound = open?.round ?? 0
  // When a round goes live, show that round: the ventures you can put money on right now.
  useEffect(() => { if (liveRound === 1 || liveRound === 2) setFilter(liveRound); else if (liveRound === 3) setFilter(3) }, [liveRound])
  const mine = account && open ? account.rounds.find((r) => r.round === open.round) : null
  const share = judge ? account?.rounds.find((r) => r.round === 3)?.money ?? 0 : 0
  const bets = useMemo(() => new Map((account?.investments ?? []).map((b) => [b.venture, b.amount])), [account])
  const shown = useMemo(() => {
    const needle = fold(q.trim())
    return ventures.filter((v) => (filter === 0 || (filter === 3 ? v.pitching : v.round === filter)) &&
      (!needle || fold(`${v.name ?? ''} ${v.builder ?? ''} ${v.n}`).includes(needle)))
  }, [ventures, filter, q])
  // "Last changed Mon, Nov 30, 10:19 AM": the day and the time the profiles last moved, on Eastern time wherever the phone is
  const updated = guide?.updated_at
    ? new Date(guide.updated_at).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    : null
  // Before anything has opened, a person who is known gets their own day in one line: their venture's number and round,
  // when their money opens and how much it is.
  const everOpened = (guide?.rounds ?? []).some((r) => r.opens_at)
  const me = account?.person
  const own = me?.role === 'student' && me.venture ? ventures.find((v) => v.n === me.venture) : null
  const purse = (r: number) => account?.rounds.find((x) => x.round === r)?.money ?? 0
  const yours = !account || everOpened ? null
    : judge ? (share > 0 ? `Your ${usdShort(share)} is for the pitches, after both rounds. When you visit a venture, open its page to leave the builder a note.` : null)
    : own ? `Venture ${pad2(own.n)} is yours. You demo in round ${roundWord(own.round)}, and in round ${roundWord(3 - own.round)} you have ${usdShort(purse(3 - own.round))} to back the others.`
    : purse(1) > 0 && purse(2) > 0 ? `You have ${usdShort(purse(1))} to back ventures in each round.`
    : null
  // no clock times on any screen: the day's times may move (her word, 2026-11-30). The countdown is the clock.
  const tabs: { id: Filter; label: string }[] = [
    { id: 0, label: 'All' }, { id: 1, label: 'Round one' }, { id: 2, label: 'Round two' },
    ...(anyPitching ? [{ id: 3 as Filter, label: 'Pitching' }] : []),
  ]

  return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-24">
      {open ? (
        <section className="pt-6" data-testid="live-head">
          {mine && mine.money > 0 ? (
            <>
              <h1 className="num display text-hero" data-testid="live-left">{usd(mine.left)}</h1>
              <p className="mt-1.5 text-body text-ink-soft">left{open.round === 3 ? ' of your share, for the pitches' : ` in round ${roundWord(open.round)}`}{judge ? '.' : `. Back at least three: one up to ${usdShort(mine.top_cap)}, the rest up to ${usdShort(mine.other_cap)} each.`}</p>
            </>
          ) : judge && open.round !== 3 ? (
            <>
              <h1 className="display text-title">{share > 0 ? `Your ${usdShort(share)} is for the pitches.` : 'Your money is for the pitches.'}</h1>
              <p className="mt-1.5 text-body text-ink-soft">When you visit a venture, open its page to leave the builder a note.</p>
            </>
          ) : (
            <h1 className="display text-title">
              {open.round === 3 ? (judge ? 'Your share is not open.' : 'The judges are backing the pitches.') : account ? `You demo in round ${roundWord(open.round)}. Your money is for the other round.` : `Round ${roundWord(open.round)} is live.`}
            </h1>
          )}
          {offline && <p role="status" className="mt-3 rounded-control border border-line-strong bg-surface px-3 py-2 text-small text-ink-soft">You are offline. Nothing can be placed until you are back.</p>}
        </section>
      ) : (
        <section className="pt-7 sm:pt-10">
          {/* the same three beats as the room's board, in Kendyl's words */}
          <h1 className="display text-hero text-money" data-testid="guide-head"><span className="block">{ventures.length ? `${ventures.length} Ventures.` : 'The ventures.'}</span><span className="block">45 Days.</span></h1>
          <p className="mt-3 max-w-[30ch] text-lead font-medium leading-snug text-ink [text-wrap:balance]" data-testid="guide-charge">Fund the <span className="text-builder">Builder</span> who demonstrates the strongest AI judgment.</p>
          {yours && (
            <div className="mt-5 rounded-card border border-line-strong bg-surface p-4" data-testid="yours">
              <p className="text-body text-ink">{yours}</p>
              {own && <button onClick={() => go(`venture/${own.n}`)} className="mt-2 text-small font-semibold text-money underline underline-offset-4">Check your page</button>}
            </div>
          )}
          {/* a label, not a sentence: no full stop (her word, 2026-11-30) */}
          {updated && <p className="mt-4 text-small text-ink-muted" data-testid="last-changed">Last changed {updated}</p>}
          {offline && <p role="status" className="mt-3 rounded-control border border-line-strong bg-surface px-3 py-2 text-small text-ink-soft">You are offline. This is the last guide this phone loaded.</p>}
        </section>
      )}

      {/* sits exactly under the top bar, whatever that bar's height is right now (TopBar sets --bar-h) */}
      <div className="sticky top-[var(--bar-h,3.5rem)] z-20 -mx-4 mt-6 border-b border-line bg-bg px-4 py-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div role="tablist" aria-label="Which round" className="flex rounded-pill border border-line-strong bg-surface p-1">
            {tabs.map((t) => (
              <button key={t.id} role="tab" aria-selected={filter === t.id} onClick={() => setFilter(t.id)}
                className={cn('flex-1 whitespace-nowrap rounded-pill px-2.5 py-1.5 text-small font-medium transition-colors sm:flex-none sm:px-3.5', filter === t.id ? 'bg-ink text-bg' : 'text-ink-muted hover:text-ink')}>
                {t.label}
              </button>
            ))}
          </div>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a venture or a builder" aria-label="Find a venture or a builder"
            className="h-10 min-w-0 rounded-pill border border-line-strong bg-surface px-4 text-small text-ink placeholder:text-ink-muted sm:flex-1" />
        </div>
      </div>

      <ul className="grid grid-cols-1 gap-x-10 lg:grid-cols-2" data-testid="ventures">
        {shown.map((v) => {
          const bet = bets.get(v.n)
          return (
            <li key={v.n} className="border-b border-line">
              {/* the card opens the venture's page; the builder's name is its own link, to their LinkedIn, as on the page (her word, 2026-11-30) */}
              <div className={cn('flex w-full items-start gap-3.5 pt-4 text-left', sentence(v) ? 'pb-2' : 'pb-4')}>
                {/* the venture's name and who built it lead; the number is small, as on the venture's own page (her word,
                    2026-11-30: the big number "means nothing and takes up the most space"). It stays because the printed cards carry it. */}
                <button onClick={() => go(`venture/${v.n}`)} tabIndex={-1} aria-hidden="true" className="shrink-0">
                  <Face src={v.photo} name={v.builder} className="mt-0.5 size-11 text-small" />
                </button>
                <div className="min-w-0 flex-1">
                  <button onClick={() => go(`venture/${v.n}`)} data-n={v.n} className="group block w-full text-left">
                    <span className="line-clamp-2 text-lead font-semibold leading-snug tracking-tight text-money group-hover:underline group-hover:underline-offset-4">{v.name ?? 'Name to come'}</span>
                  </button>
                  {v.linkedin ? (
                    <a href={v.linkedin} target="_blank" rel="noreferrer noopener" aria-label={`${v.builder} on LinkedIn`} className="mt-0.5 inline-flex max-w-full items-center gap-1.5 py-0.5 text-body font-semibold text-builder underline decoration-builder/40 underline-offset-4 hover:decoration-builder" data-testid="card-linkedin">
                      <span className="truncate">{v.builder}</span><SquareArrowOutUpRight className="size-3 shrink-0 text-builder/70" aria-hidden="true" />
                    </a>
                  ) : <span className="mt-0.5 block truncate text-body font-semibold text-builder">{v.builder}</span>}
                  {(bet || account?.cx?.vote === v.n) && (
                    <div>
                      {bet ? <span className="num mr-1.5 mt-2 inline-block rounded-pill bg-money-wash px-2.5 py-0.5 text-micro font-semibold text-money">You backed it with {usdShort(bet)}</span> : null}
                      {account?.cx?.vote === v.n ? <span className="mt-2 inline-block rounded-pill border border-money px-2.5 py-0.5 text-micro font-semibold text-money" data-testid="voted-chip">Your customer experience vote</span> : null}
                    </div>
                  )}
                </div>
                <button onClick={() => go(`venture/${v.n}`)} tabIndex={-1} className="shrink-0 pt-1 text-right text-micro leading-snug text-ink-muted" aria-label={`Number ${v.n}`}>
                  <span className="block" data-testid="card-number">No. <span className="num text-small font-semibold text-money">{pad2(v.n)}</span></span>
                  {v.away ? <span className="block" data-testid="card-away">Not here today</span>
                    : (v.pitching || filter === 0) && <span className="block">{v.pitching ? 'Pitching' : `Round ${v.round === 1 ? 'one' : 'two'}`}</span>}
                </button>
              </div>
              {sentence(v) && <Objective text={sentence(v)!} onOpen={() => go(`venture/${v.n}`)} />}
            </li>
          )
        })}
      </ul>
      {guide && shown.length === 0 && <p className="py-12 text-center text-ink-muted">Nothing matches. Clear the search to see every venture.</p>}
      {guide && <p className="mt-12 text-center text-small text-ink-muted"><button onClick={() => go('account')} data-testid="guide-start-over" className="underline underline-offset-4">Not you? Start over on this phone</button></p>}
      {!guide && <ul className="mt-2 space-y-3" aria-hidden="true">{Array.from({ length: 6 }, (_, i) => <li key={i} className="h-20 animate-pulse rounded-card bg-surface" />)}</ul>}
    </main>
  )
}
