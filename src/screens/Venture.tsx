import { ArrowLeft, Play, SquareArrowOutUpRight } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useStore } from '@/app/store'
import { Face } from '@/components/bits'
import { useLiveRound } from '@/components/TopBar'
import type { Venture } from '@/lib/api'
import { Feedback } from '@/screens/Feedback'
import { InvestBar } from '@/screens/Invest'
import { JudgeNote } from '@/screens/JudgeNote'
import { pad2, roundWord } from '@/lib/format'
import { back, go } from '@/lib/router'
import { cn } from '@/lib/utils'

// A venture's page. It holds only what Kendyl kept on 2026-11-30: the number and the name in gold, one line about
// the venture, the builder (their name links to LinkedIn), the round and the partner as designed elements, one big
// button to the pitch video, and the vote for Best customer experience. What else a guest reads about a venture is
// being written and designed by another thread; nothing here is the builder's assignment text beyond their objective.
const LABEL = 'text-small font-semibold text-ink-muted'

/** Which half of the fair this venture demos in: two bars, the lit one is its round. */
function RoundMark({ round }: { round: 1 | 2 }) {
  return (
    <span className="flex gap-1" aria-hidden="true">
      {[1, 2].map((r) => <span key={r} className={cn('h-4 w-1.5 rounded-full', r === round ? 'bg-money' : 'bg-line-strong')} />)}
    </span>
  )
}

/** Best customer experience: one vote a person, given on a venture's own page. Never for your own or your partner's
 *  venture; open from round one until round two locks; it moves only when the person says so. The database decides. */
function CxVote({ v }: { v: Venture }) {
  const { account, token, askWho, vote, guide } = useStore()
  const { rounds, now } = useLiveRound()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  useEffect(() => setMsg(null), [v.n])
  if (v.feedback_only) return null
  // the same window the database keeps: from the first round's start until round two locks
  const second = rounds.find((r) => r.round === 2)
  const closed = !!second?.closes_at && Date.parse(second.closes_at) <= now
  const started = rounds.some((r) => (r.round === 1 || r.round === 2) && r.opens_at && Date.parse(r.opens_at) <= now)
  const state = closed ? 'closed' : started ? 'open' : 'not_open'
  const mine = account?.cx?.vote ?? null
  const here = mine === v.n
  const other = mine && !here ? guide?.ventures.find((x) => x.n === mine) ?? null : null
  const blocked = account?.blocked.includes(v.n) ?? false
  if (state === 'closed' && !here) return null
  const cast = async (n: number | null) => {
    if (busy) return
    setBusy(true); setMsg(null)
    const r = await vote(n)
    setBusy(false)
    if (!r.ok) setMsg(r.message)
  }
  const BTN = 'mt-3 inline-flex min-h-11 items-center rounded-control border-[1.5px] border-money px-5 py-2 text-left text-small font-semibold text-money active:bg-money-wash disabled:opacity-50'
  return (
    <section className="mt-9 rounded-card border border-line-strong p-4" data-testid="cx-vote" data-state={state}>
      <h2 className={LABEL}>Best customer experience</h2>
      {state === 'not_open' ? (
        <p className="mt-2 text-body text-ink-soft">Everyone has one vote. Voting opens when round one starts</p>
      ) : state === 'closed' ? (
        <p className="mt-2 text-body text-ink">Your vote went here</p>
      ) : blocked ? (
        <p className="mt-2 text-body text-ink-soft" data-testid="cx-blocked">Your vote goes to another venture, as your money does</p>
      ) : here ? (
        <>
          <p className="mt-2 text-body font-semibold text-ink" data-testid="cx-here">Your one vote is here</p>
          <button disabled={busy} onClick={() => cast(null)} className="mt-2 py-1 text-small text-ink-muted underline underline-offset-4" data-testid="cx-back">Take my vote back</button>
        </>
      ) : other ? (
        <>
          <p className="mt-2 text-body text-ink-soft">Your one vote is on <span className="font-semibold text-ink">{other.name}</span></p>
          <button disabled={busy} onClick={() => cast(v.n)} className={BTN} data-testid="cx-move">Move my vote to this one</button>
        </>
      ) : (
        <>
          <p className="mt-2 text-body text-ink-soft">You have one vote, for the venture that treats its customer best</p>
          <button disabled={busy} onClick={() => (token ? cast(v.n) : askWho(true, `venture/${v.n}`))} className={BTN} data-testid="cx-give">Give this venture my vote</button>
        </>
      )}
      {msg && <p role="alert" className="mt-2 text-small text-bad">{msg}</p>}
    </section>
  )
}

export function VentureScreen({ n }: { n: number }) {
  const { guide } = useStore()
  const v = guide?.ventures.find((x) => x.n === n)
  useEffect(() => { window.scrollTo(0, 0) }, [n])
  useLiveRound()

  if (!guide) return <main className="mx-auto max-w-2xl px-4 pt-10"><div className="h-64 animate-pulse rounded-card bg-surface" /></main>
  if (!v) {
    return (
      <main className="mx-auto max-w-2xl px-4 pt-16">
        <h1 className="display text-title">No venture has the number {n}.</h1>
        <button onClick={() => go('')} className="mt-4 text-money underline underline-offset-4">See every venture</button>
      </main>
    )
  }
  const line = v.canvas?.lead?.text?.trim() || v.objective
  // a partner who demos has a page of their own: their name leads there
  const partners = (v.partners ?? '').split(',').map((s) => s.trim()).filter(Boolean).map((name) => ({ name, page: guide.ventures.find((x) => x.builder === name) ?? null }))

  return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-40">
      <button onClick={back} className="mt-4 flex items-center gap-1.5 py-2 text-small text-ink-muted hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden="true" /> All ventures
      </button>

      <header className="mt-3 flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <p className="flex items-baseline gap-2.5"><span className="num text-[3.5rem] font-semibold leading-none text-money" data-testid="venture-number">{pad2(v.n)}</span><span className="text-small text-ink-muted">Venture</span></p>
          {/* the name in the same gold as the number (her word, 2026-11-30) */}
          <h1 className="display mt-3 text-hero text-money [overflow-wrap:anywhere]" data-testid="venture-name">{v.name ?? 'Name to come'}</h1>
        </div>
        <Face src={v.photo} name={v.builder} className="size-20 text-title sm:size-24" />
      </header>

      {line && (
        <section className="mt-5" data-testid="objective">
          <h2 className={LABEL}>Venture objective</h2>
          <p className="mt-1.5 text-[1.1875rem] leading-snug tracking-tight text-ink [overflow-wrap:anywhere]">{line}</p>
        </section>
      )}

      <p className="mt-4 text-lead text-ink-soft" data-testid="built-by">
        Built by{' '}
        {v.linkedin ? (
          <a href={v.linkedin} target="_blank" rel="noreferrer noopener" className="font-semibold text-ink underline decoration-line-strong underline-offset-4 hover:decoration-money" aria-label={`${v.builder} on LinkedIn`} data-testid="linkedin">
            {v.builder}<SquareArrowOutUpRight className="mb-1 ml-1.5 inline size-3.5 text-ink-muted" aria-hidden="true" />
          </a>
        ) : <span className="font-semibold text-ink">{v.builder}</span>}
      </p>

      {/* where and with whom: designed, not a sentence */}
      <dl className={cn('mt-5 grid rounded-card border border-line-strong', partners.length ? 'grid-cols-2 divide-x divide-line-strong' : 'grid-cols-1')} data-testid="facts">
        <div className="px-4 py-3.5">
          <dt className="text-micro text-ink-muted">Demos in</dt>
          <dd className="mt-1.5 flex items-center gap-2.5 text-body font-semibold text-ink"><RoundMark round={v.round} />Round {roundWord(v.round)}</dd>
        </div>
        {partners.length > 0 && (
          <div className="min-w-0 px-4 py-3.5">
            <dt className="text-micro text-ink-muted">{partners.length > 1 ? 'Partners' : 'Partner'}</dt>
            <dd className="mt-1.5 space-y-1.5">
              {partners.map((x) => x.page ? (
                <button key={x.name} onClick={() => go(`venture/${x.page!.n}`)} className="flex w-full min-w-0 items-center gap-2 text-left text-body font-semibold leading-snug text-ink hover:text-money" data-partner={x.page.n}>
                  <Face src={x.page.photo} name={x.name} className="size-6 text-[0.5625rem]" /><span className="min-w-0 underline decoration-line-strong underline-offset-4 [overflow-wrap:anywhere]">{x.name}</span>
                </button>
              ) : <p key={x.name} className="text-body font-semibold leading-snug text-ink [overflow-wrap:anywhere]">{x.name}</p>)}
            </dd>
          </div>
        )}
      </dl>
      {v.pitching && <p className="mt-3 inline-flex items-center gap-2 rounded-pill bg-money-wash px-3 py-1 text-small font-semibold text-money" data-testid="pitching">Pitching to the judges</p>}

      {/* one big, obvious way to see more: the pitch video */}
      {v.video && (
        <a href={v.video} target="_blank" rel="noreferrer noopener" className="mt-6 flex h-14 w-full items-center justify-center gap-2.5 rounded-control bg-ink text-lead font-semibold text-bg" data-testid="pitch-video">
          <Play className="size-5 fill-current" aria-hidden="true" /> Watch the pitch video
        </a>
      )}
      {v.cx_url && (
        <a href={v.cx_url} target="_blank" rel="noreferrer noopener" className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-control border border-line-strong text-body font-semibold text-ink">
          <SquareArrowOutUpRight className="size-4" aria-hidden="true" /> Try what the customer sees
        </a>
      )}

      <CxVote v={v} />

      {v.feedback_only ? <Feedback venture={v} /> : <JudgeNote n={v.n} />}

      {v.feedback_only ? null : <InvestBar venture={v} />}
    </main>
  )
}
