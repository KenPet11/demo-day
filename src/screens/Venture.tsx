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
import { firstSentence, Markdown, runTime } from '@/lib/md'
import { back, go } from '@/lib/router'
import { cn } from '@/lib/utils'

const LABEL = 'text-small font-semibold text-ink-muted'

/** Which half of the fair this venture demos in: two bars, the lit one is its round. */
function RoundMark({ round }: { round: 1 | 2 }) {
  return (
    <span className="flex gap-1" aria-hidden="true">
      {[1, 2].map((r) => <span key={r} className={cn('h-4 w-1.5 rounded-full', r === round ? 'bg-money' : 'bg-line-strong')} />)}
    </span>
  )
}

/** The builder's own words from their venture canvas: who the customer is, the job to be done, what the customer pays for. */
function Canvas({ v, first }: { v: Venture; first: string }) {
  const rows = ([['The customer', v.canvas?.customer], ['The job to be done', v.canvas?.job], ['What the customer pays for', v.canvas?.pays]] as const).filter(([, t]) => !!t?.trim())
  if (rows.length === 0) return null
  return (
    <section className="mt-9" data-testid="canvas">
      <h2 className={LABEL}>From {first}’s venture canvas</h2>
      <dl className="mt-3 border-y border-line">
        {rows.map(([label, text], i) => (
          <div key={label} className={cn('grid gap-1 py-3.5 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-5', i > 0 && 'border-t border-line')}>
            <dt className="text-small font-semibold text-ink">{label}</dt>
            {/* their words exactly; only the first letter is set as a capital */}
            <dd className="text-body leading-relaxed text-ink-soft first-letter:uppercase [overflow-wrap:anywhere]">{text}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

export function VentureScreen({ n }: { n: number }) {
  const { guide } = useStore()
  const v = guide?.ventures.find((x) => x.n === n)
  const [whole, setWhole] = useState(false)
  useEffect(() => { window.scrollTo(0, 0); setWhole(false) }, [n])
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
  const first = (v.builder ?? 'the builder').split(' ')[0]
  // a partner who demos has a page of their own: their name leads there
  const partners = (v.partners ?? '').split(',').map((s) => s.trim()).filter(Boolean).map((name) => ({ name, page: guide.ventures.find((x) => x.builder === name) ?? null }))
  const jobLine = v.job ? firstSentence(v.job) : null
  const takes = runTime(v.job_time)

  return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-40">
      <button onClick={back} className="mt-4 flex items-center gap-1.5 py-2 text-small text-ink-muted hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden="true" /> All ventures
      </button>

      <header className="mt-3 flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <p className="flex items-baseline gap-2.5"><span className="num text-[3.5rem] font-semibold leading-none text-money" data-testid="venture-number">{pad2(v.n)}</span><span className="text-small text-ink-muted">Venture</span></p>
          <h1 className="display mt-3 text-hero [overflow-wrap:anywhere]">{v.name ?? 'Name to come'}</h1>
        </div>
        <Face src={v.photo} name={v.builder} className="size-20 text-title sm:size-24" />
      </header>

      <p className="mt-4 text-lead text-ink-soft" data-testid="built-by">
        Built by{' '}
        {v.linkedin ? (
          <a href={v.linkedin} target="_blank" rel="noreferrer noopener" className="font-semibold text-ink underline decoration-line-strong underline-offset-4 hover:decoration-money" aria-label={`${v.builder} on LinkedIn`} data-testid="linkedin">
            {v.builder}<SquareArrowOutUpRight className="mb-1 ml-1.5 inline size-3.5 text-ink-muted" aria-hidden="true" />
          </a>
        ) : <span className="font-semibold text-ink">{v.builder}</span>}
      </p>

      {/* where and with whom: designed, not a sentence (her word, 2026-11-30) */}
      <dl className={cn('mt-5 grid rounded-card border border-line-strong', partners.length ? 'grid-cols-2 divide-x divide-line-strong' : 'grid-cols-1')} data-testid="facts">
        <div className="px-4 py-3.5">
          <dt className="text-micro text-ink-muted">Demos in</dt>
          <dd className="mt-1.5 flex items-center gap-2.5 text-body font-semibold text-ink"><RoundMark round={v.round} />Round {roundWord(v.round)}</dd>
        </div>
        {partners.length > 0 && (
          <div className="min-w-0 px-4 py-3.5">
            <dt className="text-micro text-ink-muted">{partners.length > 1 ? 'Partners' : 'Partner'}</dt>
            <dd className="mt-1.5 space-y-1.5">
              {partners.map((p) => p.page ? (
                <button key={p.name} onClick={() => go(`venture/${p.page!.n}`)} className="flex w-full min-w-0 items-center gap-2 text-left text-body font-semibold leading-snug text-ink hover:text-money" data-partner={p.page.n}>
                  <Face src={p.page.photo} name={p.name} className="size-6 text-[0.5625rem]" /><span className="min-w-0 underline decoration-line-strong underline-offset-4 [overflow-wrap:anywhere]">{p.name}</span>
                </button>
              ) : <p key={p.name} className="text-body font-semibold leading-snug text-ink [overflow-wrap:anywhere]">{p.name}</p>)}
            </dd>
          </div>
        )}
      </dl>
      {v.pitching && <p className="mt-3 inline-flex items-center gap-2 rounded-pill bg-money-wash px-3 py-1 text-small font-semibold text-money" data-testid="pitching">Pitching to the judges</p>}

      {v.video && (v.thumb ? (
        <a href={v.video} target="_blank" rel="noreferrer noopener" className="group relative mt-6 block overflow-hidden rounded-card border border-line-strong bg-surface" data-testid="pitch-video">
          {/* the picture at its own shape: it was cropped by hand to show the product and nothing private, so nothing more is cut here */}
          <img src={v.thumb} alt="" loading="lazy" decoding="async" className="block h-auto w-full" />
          <span className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent" aria-hidden="true" />
          <span className="absolute inset-x-3.5 bottom-3.5 flex items-center gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-cta text-cta-ink transition-transform group-active:scale-95"><Play className="ml-0.5 size-5 fill-current" aria-hidden="true" /></span>
            <span className="text-body font-semibold text-white">Watch {first}’s three-minute pitch</span>
          </span>
        </a>
      ) : (
        <a href={v.video} target="_blank" rel="noreferrer noopener" className="mt-6 inline-flex h-11 items-center gap-2 rounded-pill bg-ink px-5 text-small font-semibold text-bg" data-testid="pitch-video">
          <Play className="size-4 fill-current" aria-hidden="true" /> Watch the three-minute pitch
        </a>
      ))}

      {v.objective && (
        <section className="mt-8" data-testid="objective">
          <h2 className={LABEL}>Venture objective</h2>
          <p className="mt-2 text-[1.1875rem] leading-snug tracking-tight text-ink [overflow-wrap:anywhere]">{v.objective}</p>
        </section>
      )}

      <Canvas v={v} first={first} />

      {v.job ? (
        <section className="mt-9" data-testid="live-job">
          <h2 className={LABEL}>Run live at {first}’s table{takes ? `, ${takes}` : ''}</h2>
          {!whole ? (
            <p className="mt-2 line-clamp-2 text-body leading-relaxed text-ink-soft [overflow-wrap:anywhere]">{jobLine}</p>
          ) : (
            <>
              <Markdown text={v.job} className="mt-2 space-y-3 text-body leading-relaxed text-ink-soft" />
              {v.job_time && <Markdown text={v.job_time} className="mt-3 space-y-2 text-body leading-relaxed text-ink-soft" />}
            </>
          )}
          <button onClick={() => setWhole((w) => !w)} className="mt-1.5 text-small font-medium text-money" data-testid="job-more">{whole ? 'Show less' : 'Show the whole job'}</button>
        </section>
      ) : v.feedback_only ? null : (
        <p className="mt-9 rounded-card border border-dashed border-line-strong p-4 text-small text-ink-muted">This builder has not posted the job they will run live yet.</p>
      )}

      {v.cx_url && (
        <a href={v.cx_url} target="_blank" rel="noreferrer noopener" className="mt-7 inline-flex h-11 items-center gap-2 rounded-pill border border-line-strong px-5 text-small font-semibold text-ink">
          <SquareArrowOutUpRight className="size-4" aria-hidden="true" /> Try what the customer sees
        </a>
      )}

      {v.feedback_only ? <Feedback venture={v} /> : <JudgeNote n={v.n} />}

      {v.feedback_only ? null : <InvestBar venture={v} />}
    </main>
  )
}
