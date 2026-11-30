import { ArrowLeft, ChevronRight, Clock, Play, SquareArrowOutUpRight } from 'lucide-react'
import { Fragment, useEffect } from 'react'
import { useStore } from '@/app/store'
import { Face } from '@/components/bits'
import { useLiveRound } from '@/components/TopBar'
import type { Story, Venture } from '@/lib/api'
import { Feedback } from '@/screens/Feedback'
import { InvestBar } from '@/screens/Invest'
import { JudgeNote } from '@/screens/JudgeNote'
import { pad2, roundWord } from '@/lib/format'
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
          return (
            <li key={i} className="relative flex gap-3.5 pb-6 last:pb-0" data-who={s.who} data-decision={s.decision ? '' : undefined}>
              {/* the line that joins one step to the next */}
              {i < steps.length - 1 && <span className="absolute bottom-0 left-[1.1875rem] top-0 w-px bg-line-strong" aria-hidden="true" />}
              <span className="relative flex w-10 shrink-0 justify-center">
                {person
                  ? <Face src={v.photo} name={v.builder} className={cn('size-10 text-small', s.decision && 'ring-2 ring-money')} />
                  : <span className="mt-1.5 size-2.5 rounded-full bg-ink-muted ring-4 ring-bg" aria-hidden="true" />}
              </span>
              {s.decision ? (
                <div className="min-w-0 flex-1 rounded-[1.125rem] bg-money-wash px-4 py-3.5">
                  <p className="text-small font-semibold text-money">{first} decides</p>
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
  const story: Story = v.story ?? {}
  // the name the builder goes by, else their first name
  const first = said(story.goes_by) ? story.goes_by : (v.builder ?? 'the builder').split(' ')[0]
  // a partner who demos has a page of their own: their face and name lead there
  const partners = (v.partners ?? '').split(',').map((s) => s.trim()).filter(Boolean).map((name) => ({ name, page: guide.ventures.find((x) => x.builder === name) ?? null }))
  const table = story.table && said(story.table.text) ? story.table : null
  const learned = said(story.learned) ? story.learned : null
  const spark = typeof v.spark === 'number' && v.spark > 0 ? v.spark : null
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
              <a href={v.linkedin} target="_blank" rel="noreferrer noopener" className="block text-[1.375rem] font-semibold leading-tight text-ink underline decoration-line-strong underline-offset-4 hover:decoration-money" aria-label={`${v.builder} on LinkedIn`} data-testid="linkedin">
                {v.builder}<SquareArrowOutUpRight className="mb-1 ml-1.5 inline size-3.5 text-ink-muted" aria-hidden="true" />
              </a>
            ) : <p className="text-[1.375rem] font-semibold leading-tight text-ink">{v.builder}</p>}
          </div>
        </div>
      </header>

      {/* when and with whom: one slim row of two designed pieces, never a sentence. The partner's face and first name lead to their page. */}
      <div className="mt-4 flex flex-wrap items-center gap-2" data-testid="facts">
        <p className="flex h-10 items-center gap-2.5 rounded-pill bg-surface px-3.5 text-body font-semibold text-ink" data-testid="round"><RoundMark round={v.round} />Round {roundWord(v.round)}</p>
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

      {/* what it is, then why anyone wants it: said the way a person would say it */}
      {said(story.line) && <p className="mt-6 text-[1.5rem] font-semibold leading-[1.2] tracking-tight text-ink [overflow-wrap:anywhere] sm:text-[1.75rem]" data-testid="line">{story.line}</p>}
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
              <p className="flex items-baseline gap-2.5"><span className={`${FIG} text-[2.5rem]`}>{spark.toLocaleString('en-US')}</span><span className="text-lead font-semibold text-ink">Spark</span></p>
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

      {table && (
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
          <SquareArrowOutUpRight className="size-4" aria-hidden="true" /> Try what the customer sees
        </a>
      )}

      {v.feedback_only ? <Feedback venture={v} /> : <JudgeNote n={v.n} />}

      {v.feedback_only ? null : <InvestBar venture={v} />}
    </main>
  )
}
