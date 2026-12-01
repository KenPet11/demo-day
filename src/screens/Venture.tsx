import { ArrowLeft, ChevronRight, Clock, Play, SquareArrowOutUpRight, UserRound } from 'lucide-react'
import { Fragment, useEffect, useRef, useState } from 'react'
import { useStore } from '@/app/store'
import { Face } from '@/components/bits'
import { useLiveRound } from '@/components/TopBar'
import type { Story, Venture } from '@/lib/api'
import { Feedback } from '@/screens/Feedback'
import { InvestBar } from '@/screens/Invest'
import { JudgeNote } from '@/screens/JudgeNote'
import { ordinal, pad2, roundWord, usd } from '@/lib/format'
import { standing } from '@/lib/rules'
import { back, go } from '@/lib/router'
import { cn } from '@/lib/utils'

const said = (s?: string | null): s is string => !!s?.trim()

/** Which half of the fair this venture demos in: two segments side by side, the lit one is its round. */
function RoundMark({ round }: { round: 1 | 2 }) {
  return (
    <span className="flex gap-[3px]" aria-hidden="true">
      {[1, 2].map((r) => <span key={r} className={cn('h-1.5 w-3.5 rounded-full', r === round ? 'bg-money' : 'bg-line-strong')} />)}
    </span>
  )
}

/** A large gold figure. Set with the typeface's ordinary numerals: its fixed-width 1 carries a foot that reads as a typewriter face at this size.
 *  (Sizes and colours sit in one plain string, never through cn(): it drops a size class that stands beside a colour class.) */
/** Whether a builder's Spark is drawn against the class's lowest and highest. Off: she has not asked for the comparison. */
const SPARK_AGAINST_CLASS = false

const FIG ='whitespace-nowrap font-semibold leading-none tracking-[-0.02em] proportional-nums text-money'

/** A sentence whose figures stand out: anything between two pairs of asterisks is set large and gold. */
function Figures({ text }: { text: string }) {
  return <>{text.split('**').map((part, i) => i % 2 ? <span key={i} className={`${FIG} text-[1.45em]`}>{part}</span> : <Fragment key={i}>{part}</Fragment>)}</>
}

/** The sign it works: one plain sentence, and the amounts behind it drawn to scale (or one figure). */
function Proof({ proof }: { proof: NonNullable<Story['proof']> }) {
  const bars = (proof.bars ?? []).filter((b) => b && b.value > 0)
  const top = Math.max(1, ...bars.map((b) => b.value))
  return (
    <section className="mt-8 rounded-card bg-surface p-5" data-testid="proof">
      <p className="text-[1.1875rem] font-semibold leading-snug tracking-tight text-ink [text-wrap:balance]">{proof.says}</p>
      {bars.length > 0 && (
        <dl className="mt-5 space-y-4">
          {bars.map((b, i) => {
            const own = i === bars.length - 1
            return (
              <div key={i}>
                <dt className={own ? 'text-small font-semibold text-ink' : 'text-small text-ink-muted'}>{b.label}</dt>
                <dd className="mt-1.5 flex items-center gap-3">
                  <span className={cn('h-3 rounded-full', own ? 'bg-money' : 'bg-line-strong')} style={{ width: `max(1.5rem, calc((100% - 9rem) * ${b.value / top}))` }} aria-hidden="true" />
                  <span className={own ? `${FIG} text-[1.75rem]` : 'whitespace-nowrap text-lead font-semibold leading-none tracking-[-0.02em] proportional-nums text-ink-soft'}>{b.text}</span>
                </dd>
              </div>
            )
          })}
        </dl>
      )}
      {bars.length === 0 && proof.figure && said(proof.figure.value) && (
        <p className="mt-4 flex items-end gap-3.5">
          <span className={`${FIG} text-[3.25rem]`}>{proof.figure.value}</span>
          <span className="pb-0.5 text-small leading-snug text-ink-soft">{proof.figure.label}</span>
        </p>
      )}
      {said(proof.note) && <p className="mt-5 border-t border-line pt-3.5 text-small leading-snug text-ink-soft">{proof.note}</p>}
    </section>
  )
}

/** Who does what, in order. The AI's steps are quiet; the step where a person decides carries the builder's face and the gold. */
function Steps({ story, v, first }: { story: Story; v: Venture; first: string }) {
  const steps = (story.steps ?? []).filter((s) => said(s?.text))
  if (steps.length === 0) return null
  return (
    <section className="mt-10" data-testid="steps">
      <h2 className="text-title font-semibold leading-tight tracking-tight text-ink [text-wrap:balance]">{said(story.steps_title) ? story.steps_title : `What the AI does, and where ${first} steps in`}</h2>
      <ol className="mt-5">
        {steps.map((s, i) => {
          const person = s.who === 'person'
          // the one who decides is the builder unless the step names someone else (the customer, an attorney): then no builder's face
          const other = said(s.by) ? s.by : null
          return (
            <li key={i} className="relative flex gap-3.5 pb-6 last:pb-0" data-who={s.who} data-decision={s.decision ? '' : undefined}>
              {/* the line that joins one step to the next */}
              {i < steps.length - 1 && <span className="absolute bottom-0 left-[1.1875rem] top-0 w-px bg-line-strong" aria-hidden="true" />}
              <span className="relative flex w-10 shrink-0 justify-center">
                {person && other
                  ? <span className="flex size-10 items-center justify-center rounded-full bg-surface ring-2 ring-money" aria-hidden="true"><UserRound className="size-5 text-money" /></span>
                  : person
                  ? <Face src={v.photo} name={v.builder} className={cn('size-10 text-small', s.decision && 'ring-2 ring-money')} />
                  : <span className="mt-1.5 size-2.5 rounded-full bg-ink-muted ring-4 ring-bg" aria-hidden="true" />}
              </span>
              {s.decision ? (
                <div className="min-w-0 flex-1 rounded-[1.125rem] bg-money-wash px-4 py-3.5">
                  <p className="text-small font-semibold text-money" data-testid="decides">{other ?? first} decides</p>
                  <p className="mt-1 text-lead font-semibold leading-snug text-ink [overflow-wrap:anywhere]">{s.text}</p>
                  {said(s.why) && <p className="mt-2 text-body leading-snug text-ink-soft [overflow-wrap:anywhere]">{s.why}</p>}
                </div>
              ) : (
                <p className={`min-w-0 flex-1 text-lead leading-snug text-ink [overflow-wrap:anywhere] ${person ? 'self-center' : ''}`}>{s.text}</p>
              )}
            </li>
          )
        })}
      </ol>
    </section>
  )
}

/** Best customer experience: one vote a person, given on a venture's own page. Never for your own or your partner's
 *  venture; open from round one until round two locks; it moves only when the person says so. The database decides. */
function CxVote({ v, at }: { v: Venture; at: 'top' | 'bottom' }) {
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
  // while the vote is open and this venture can take it, it is one plain button at the top of the page (her word,
  // 2026-11-30: "making it more obvious"); before it opens, after it closes, and on your own venture, it is a note lower down
  const live = state === 'open' && !blocked
  if ((at === 'top') !== live) return null
  const cast = async (n: number | null) => {
    if (busy) return
    setBusy(true); setMsg(null)
    const r = await vote(n)
    setBusy(false)
    if (!r.ok) setMsg(r.message)
  }
  const BTN = 'mt-3 inline-flex min-h-11 items-center rounded-control border-[1.5px] border-money px-5 py-2 text-left text-small font-semibold text-money active:bg-money-wash disabled:opacity-50'
  const WIDE = 'flex min-h-13 w-full items-center justify-center rounded-control border-[1.5px] border-money px-5 py-2 text-center text-lead font-semibold text-money active:bg-money-wash disabled:opacity-50'
  if (at === 'top') {
    return (
      <div className="mt-2.5" data-testid="cx-vote" data-state={state}>
        {here ? (
          <div className="flex min-h-13 items-center justify-between gap-3 rounded-control border-[1.5px] border-money px-5 py-2">
            <p className="text-body font-semibold text-money" data-testid="cx-here">Your vote for Best Customer Experience is here</p>
            <button disabled={busy} onClick={() => cast(null)} className="shrink-0 py-1 text-small text-ink-muted underline underline-offset-4" data-testid="cx-back">Take it back</button>
          </div>
        ) : other ? (
          <>
            <button disabled={busy} onClick={() => cast(v.n)} className={WIDE} data-testid="cx-move">Move my vote for Best Customer Experience here</button>
            <p className="mt-1.5 text-center text-small text-ink-muted">Your one vote is on <span className="font-semibold text-ink-soft">{other.name}</span></p>
          </>
        ) : (
          <button disabled={busy} onClick={() => (token ? cast(v.n) : askWho(true, `venture/${v.n}`))} className={WIDE} data-testid="cx-give">Vote for Best Customer Experience</button>
        )}
        {msg && <p role="alert" className="mt-2 text-small text-bad">{msg}</p>}
      </div>
    )
  }
  return (
    <section className="mt-9 rounded-card border border-line-strong p-4" data-testid="cx-vote" data-state={state}>
      <h2 className="text-small font-semibold text-ink-muted">Best Customer Experience</h2>
      {state === 'not_open' ? (
        <p className="mt-2 text-body text-ink-soft">Everyone has one vote. Voting opens when round one starts.</p>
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
  const { guide, account, token, askWho, sparkOut } = useStore()
  const v = guide?.ventures.find((x) => x.n === n)
  useEffect(() => { window.scrollTo(0, 0) }, [n])
  const { rounds, now } = useLiveRound()
  // money can be placed here right now: the page's own button at the top is the way in, and the bar pinned to the
  // bottom of the screen only takes over once that button has scrolled out of sight
  const st = v && !v.feedback_only ? standing(account, v, now, rounds) : null
  const canBack = st === 'open' || st === 'unknown'
  const topRef = useRef<HTMLDivElement>(null)
  const [topSeen, setTopSeen] = useState(true)
  useEffect(() => {
    const el = topRef.current
    if (!el || typeof IntersectionObserver === 'undefined') { setTopSeen(false); return }
    setTopSeen(true)
    const io = new IntersectionObserver(([e]) => setTopSeen(e.isIntersecting))
    io.observe(el)
    return () => io.disconnect()
  }, [canBack, n, !!guide])

  if (!guide) return <main className="mx-auto max-w-2xl px-4 pt-10"><div className="h-64 animate-pulse rounded-card bg-surface" /></main>
  if (!v) {
    return (
      <main className="mx-auto max-w-2xl px-4 pt-16">
        <h1 className="display text-title">No venture has the number {n}.</h1>
        <button onClick={() => go('')} className="mt-4 text-money underline underline-offset-4">See every venture</button>
      </main>
    )
  }
  const story: Story = v.story ?? {}
  // the name the builder goes by, else their first name
  const first = said(story.goes_by) ? story.goes_by : (v.builder ?? 'the builder').split(' ')[0]
  // a partner who demos has a page of their own: their face and name lead there
  const partners = (v.partners ?? '').split(',').map((s) => s.trim()).filter(Boolean).map((name) => ({ name, page: guide.ventures.find((x) => x.builder === name) ?? null }))
  const table = story.table && said(story.table.text) ? story.table : null
  // until a venture has its story, the one sentence that was loaded before it
  const line = story.line || v.canvas?.lead?.text || v.objective
  const learned = said(story.learned) ? story.learned : null
  const spark = typeof v.spark === 'number' && v.spark > 0 ? v.spark : null
  // their place in the class by Spark, small beside the figure: credit where it is due (her word, 2026-11-30). Equal Spark shares a place.
  // It shows only once the Most Spark Points award has been revealed on the room's board, so the page does not give the winner away (her word, 2026-12-01).
  const sparkPlace = sparkOut && spark != null ? 1 + guide.ventures.filter((x) => typeof x.spark === 'number' && x.spark > spark).length : null
  const mine = account?.investments.find((b) => b.venture === v.n)
  // a long name is set smaller so it never runs past two lines on a phone and the sentence under it stays on the first screen
  const len = (v.name ?? '').length
  const nameSize = len <= 16 ? 'text-hero' : len <= 30 ? 'text-[1.875rem] sm:text-[2.5rem]' : 'text-[1.625rem] sm:text-[2.25rem]'

  return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-28">
      {/* the number is small and out of the way: it is only how a guest matches this page to the printed card on a table (her word, 2026-11-30: the big number "means nothing") */}
      <div className="mt-2 flex items-center justify-between gap-3">
        <button onClick={back} className="flex items-center gap-1.5 py-2 text-small text-ink-muted hover:text-ink">
          <ArrowLeft className="size-4" aria-hidden="true" /> All ventures
        </button>
        <p className="flex items-baseline gap-1.5 text-small text-ink-muted" aria-label={`Number ${v.n}`}>No.<span className="num text-body font-semibold text-money" data-testid="venture-number">{pad2(v.n)}</span></p>
      </div>

      {/* first on the screen: the venture's name, in gold, and who built it, face and name */}
      <header className="mt-1.5">
        <h1 className={`display ${nameSize} text-money [overflow-wrap:anywhere] [text-wrap:balance]`} data-testid="venture-name">{v.name ?? 'Name to come'}</h1>
        <div className="mt-4 flex items-center gap-3.5" data-testid="built-by">
          <Face src={v.photo} name={v.builder} className="size-16 shrink-0 text-title sm:size-20" />
          {/* the name alone: no "Built by" over it (her taste, 2026-11-30: names only) */}
          <div className="min-w-0">
            {v.linkedin ? (
              <a href={v.linkedin} target="_blank" rel="noreferrer noopener" className="block text-[1.375rem] font-semibold leading-tight text-builder underline decoration-builder/40 underline-offset-4 hover:decoration-builder" aria-label={`${v.builder} on LinkedIn`} data-testid="linkedin">
                {v.builder}<SquareArrowOutUpRight className="mb-1 ml-1.5 inline size-3.5 text-builder/70" aria-hidden="true" />
              </a>
            ) : <p className="text-[1.375rem] font-semibold leading-tight text-builder">{v.builder}</p>}
          </div>
        </div>
      </header>

      {/* when and with whom: one slim row of two designed pieces, never a sentence. The partner's face and first name lead to their page. */}
      <div className="mt-4 flex flex-wrap items-center gap-2" data-testid="facts">
        <p className="flex h-10 items-center gap-2.5 rounded-pill bg-surface px-3.5 text-body font-semibold text-ink" data-testid="round"><RoundMark round={v.round} />Round {roundWord(v.round)}</p>
        {v.away && <p className="flex h-10 items-center rounded-pill border border-line-strong px-3.5 text-body font-semibold text-ink" data-testid="away">Not here today</p>}
        {partners.map((x) => x.page ? (
          <button key={x.name} onClick={() => go(`venture/${x.page!.n}`)} aria-label={`Partner: ${x.name}. Open their page`} className="group flex h-10 items-center gap-2 rounded-pill bg-surface pl-1.5 pr-2 text-body text-ink" data-partner={x.page.n}>
            <Face src={x.page.photo} name={x.name} className="size-7 text-[0.5625rem]" />
            <span className="text-ink-muted">Partner</span>
            <span className="font-semibold group-hover:text-money">{x.name.split(' ')[0]}</span>
            <ChevronRight className="size-4 shrink-0 text-ink-muted group-hover:text-money" aria-hidden="true" />
          </button>
        ) : (
          <p key={x.name} className="flex h-10 items-center gap-2 rounded-pill bg-surface px-3.5 text-body text-ink"><span className="text-ink-muted">Partner</span><span className="font-semibold">{x.name}</span></p>
        ))}
      </div>
      {v.pitching && <p className="mt-3 inline-flex items-center gap-2 rounded-pill bg-money-wash px-3 py-1 text-small font-semibold text-money" data-testid="pitching">Pitching to the judges</p>}

      {/* while they are open, the two things a guest came to do sit here, plain and first: back it, and vote (her word, 2026-11-30) */}
      <div ref={topRef} className={canBack ? 'mt-5' : 'mt-2.5'} data-testid="top-actions">
        {canBack && (mine ? (
          <div className="flex items-center gap-3 rounded-card bg-money-wash py-2.5 pl-5 pr-2.5">
            <p className="flex-1 text-body font-semibold text-money">You backed it with {usd(mine.amount)}.</p>
            <button onClick={() => go(`invest/${v.n}`)} className="h-11 rounded-control bg-cta px-5 text-body font-semibold text-cta-ink active:bg-cta-press" data-testid="back-it">Change</button>
          </div>
        ) : (
          <button onClick={() => (token ? go(`invest/${v.n}`) : askWho(true, `invest/${v.n}`))} className="flex h-14 w-full items-center justify-center rounded-control bg-cta text-[1.1875rem] font-semibold text-cta-ink active:bg-cta-press" data-testid="back-it">Back this venture $$$</button>
        ))}
        <CxVote v={v} at="top" />
      </div>

      {/* what it is, then why anyone wants it: said the way a person would say it */}
      {said(line) && <p className="mt-6 text-[1.5rem] font-semibold leading-[1.2] tracking-tight text-ink [overflow-wrap:anywhere] sm:text-[1.75rem]" data-testid="line">{line}</p>}
      {said(story.why) && <p className="mt-4 text-lead leading-normal text-ink-soft [overflow-wrap:anywhere]" data-testid="why">{story.why}</p>}

      {story.proof && said(story.proof.says) && <Proof proof={story.proof} />}

      <Steps story={story} v={v} first={first} />

      {story.business && said(story.business.text) && (
        <section className="mt-10" data-testid="business">
          <h2 className="text-title font-semibold leading-tight tracking-tight text-ink">The business</h2>
          <p className="mt-3 text-[1.1875rem] leading-[1.5] text-ink [overflow-wrap:anywhere]"><Figures text={story.business.text} /></p>
          {said(story.business.note) && <p className="mt-3 text-body leading-snug text-ink-soft">{story.business.note}</p>}
        </section>
      )}

      {/* the builder's work in the course (her word, 2026-11-30): one thing they learned, from their own reflections, and their Spark with what it stands for */}
      {(learned || spark != null) && (
        <section className="mt-10" data-testid="in-the-course">
          <h2 className="text-title font-semibold leading-tight tracking-tight text-ink">{first} in the course</h2>
          {learned && (
            <figure className="mt-4 border-l-2 border-money pl-4" data-testid="learned">
              <figcaption className="text-small font-semibold text-money">What {first} learned building it</figcaption>
              <p className="mt-1.5 text-lead leading-snug text-ink [overflow-wrap:anywhere]">{learned}</p>
            </figure>
          )}
          {spark != null && (
            <div className="mt-5 rounded-card bg-surface p-5" data-testid="spark">
              <div className="flex items-baseline justify-between gap-3">
                <p className="flex items-baseline gap-2.5"><span className={`${FIG} text-[2.5rem]`}>{spark.toLocaleString('en-US')}</span><span className="text-lead font-semibold text-ink">Spark</span></p>
                {sparkPlace != null && <p className="shrink-0 text-small text-ink-soft" data-testid="spark-place"><span className="font-semibold text-ink">{ordinal(sparkPlace)}</span> in the class</p>}
              </div>
              <p className="mt-2.5 text-body leading-snug text-ink-soft">The course’s points for shipping each week’s work on time and for helping classmates.{said(story.gave) ? ` ${story.gave}` : ''}</p>
              {/* off by design: a page makes each venture look great, so Spark is not drawn against classmates. One switch (SPARK_AGAINST_CLASS) turns it on. */}
              {SPARK_AGAINST_CLASS && guide.spark_class && guide.spark_class.high > guide.spark_class.low && (
                <div className="mt-4" data-testid="spark-scale">
                  <div className="relative h-1.5 rounded-full bg-line-strong"><span className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-money" style={{ left: `${Math.max(0, Math.min(100, ((spark - guide.spark_class.low) / (guide.spark_class.high - guide.spark_class.low)) * 100))}%` }} /></div>
                  <p className="mt-2 flex justify-between text-micro text-ink-muted"><span>Class low {guide.spark_class.low.toLocaleString('en-US')}</span><span>Class high {guide.spark_class.high.toLocaleString('en-US')}</span></p>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {table && !v.away && (
        <section className="mt-10 rounded-card border border-money/50 p-5" data-testid="at-the-table">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-small font-semibold text-money">At {first}’s table</h2>
            {said(table.takes) && <p className="flex items-center gap-1.5 text-small text-ink-soft"><Clock className="size-3.5" aria-hidden="true" />{table.takes}</p>}
          </div>
          <p className="mt-2 text-lead leading-snug text-ink [overflow-wrap:anywhere]">{table.text}</p>
        </section>
      )}

      {v.video && (
        <a href={v.video} target="_blank" rel="noreferrer noopener" className={`flex h-14 w-full items-center justify-center gap-2.5 rounded-control bg-ink text-lead font-semibold text-bg active:opacity-90 ${table ? 'mt-3' : 'mt-10'}`} data-testid="pitch-video">
          <Play className="size-5 fill-current" aria-hidden="true" /> Watch the pitch video
        </a>
      )}
      {v.cx_url && (
        <a href={v.cx_url} target="_blank" rel="noreferrer noopener" className={`flex h-12 w-full items-center justify-center gap-2 rounded-control border border-line-strong text-body font-semibold text-ink ${v.video ? 'mt-2.5' : table ? 'mt-3' : 'mt-8'}`} data-testid="try-it">
          <SquareArrowOutUpRight className="size-4" aria-hidden="true" /> Try the experience
        </a>
      )}

      {/* the vote for Best customer experience is the release thread's, carried over whole from main */}
      <CxVote v={v} at="bottom" />

      {v.away
        ? <p className="mt-9 rounded-card border border-line-strong p-4 text-body text-ink-soft" data-testid="away-note">{first} is not here today, so {v.name} takes no money and no votes.</p>
        : v.feedback_only ? <Feedback venture={v} /> : <JudgeNote n={v.n} />}

      {v.feedback_only ? null : <InvestBar venture={v} quiet={topSeen} />}
    </main>
  )
}
