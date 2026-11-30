import { ArrowLeft, Play, SquareArrowOutUpRight } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useStore } from '@/app/store'
import { Face } from '@/components/bits'
import { useLiveRound } from '@/components/TopBar'
import { Feedback, FeedbackBar } from '@/screens/Feedback'
import { InvestBar } from '@/screens/Invest'
import { JudgeNote } from '@/screens/JudgeNote'
import { pad2, roundWord } from '@/lib/format'
import { Markdown } from '@/lib/md'
import { back, go } from '@/lib/router'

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
        <h1 className="display text-title">No venture at table {n}.</h1>
        <button onClick={() => go('')} className="mt-4 text-money underline underline-offset-4">See every venture</button>
      </main>
    )
  }
  const long = (v.job?.length ?? 0) > 520

  return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-40">
      <button onClick={back} className="mt-4 flex items-center gap-1.5 py-2 text-small text-ink-muted hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden="true" /> All ventures
      </button>

      <header className="mt-3 flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <p className="num text-[3.5rem] font-semibold leading-none text-money">{pad2(v.n)}</p>
          <h1 className="display mt-3 text-hero [overflow-wrap:anywhere]">{v.name ?? 'Name to come'}</h1>
        </div>
        <Face src={v.photo} name={v.builder} className="size-20 text-title sm:size-24" />
      </header>

      <p className="mt-4 text-lead text-ink-soft">Built by <span className="font-semibold text-ink">{v.builder}</span></p>
      <p className="mt-1.5 text-small text-ink-muted">Table {v.n}. Demos in round {roundWord(v.round)}.{v.partners ? ` Partner: ${v.partners}.` : ''}{v.pitching ? ' Pitching to the judges.' : ''}</p>

      {v.objective && <p className="mt-7 text-[1.1875rem] leading-snug tracking-tight text-ink [overflow-wrap:anywhere]">{v.objective}</p>}

      {v.job ? (
        <section className="mt-9">
          <h2 className="text-small font-semibold text-ink-muted">The job they run live</h2>
          <div className={long && !whole ? 'relative mt-3 max-h-56 overflow-hidden' : 'mt-3'}>
            <Markdown text={v.job} className="space-y-3 text-body leading-relaxed text-ink-soft" />
            {long && !whole && <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-bg to-transparent" />}
          </div>
          {long && <button onClick={() => setWhole((w) => !w)} className="mt-2 text-small font-medium text-money">{whole ? 'Show less' : 'Read the whole job'}</button>}
        </section>
      ) : (
        <section className="mt-9 rounded-card border border-dashed border-line-strong p-4 text-small text-ink-muted">
          This builder has not posted the job they will run live yet.
        </section>
      )}

      {v.job_time && (
        <section className="mt-8">
          <h2 className="text-small font-semibold text-ink-muted">How long it takes</h2>
          <Markdown text={v.job_time} className="mt-2 space-y-2 text-body leading-relaxed text-ink-soft" />
        </section>
      )}

      {(v.video || v.cx_url) && (
        <section className="mt-8 flex flex-wrap gap-2.5">
          {v.video && (
            <a href={v.video} target="_blank" rel="noreferrer noopener" className="inline-flex h-11 items-center gap-2 rounded-pill bg-ink px-5 text-small font-semibold text-bg">
              <Play className="size-4 fill-current" aria-hidden="true" /> Watch the three-minute pitch
            </a>
          )}
          {v.cx_url && (
            <a href={v.cx_url} target="_blank" rel="noreferrer noopener" className="inline-flex h-11 items-center gap-2 rounded-pill border border-line-strong px-5 text-small font-semibold text-ink">
              <SquareArrowOutUpRight className="size-4" aria-hidden="true" /> Try what the customer sees
            </a>
          )}
        </section>
      )}

      {v.feedback_only ? <Feedback venture={v} /> : <JudgeNote n={v.n} />}

      {v.feedback_only ? <FeedbackBar venture={v} /> : <InvestBar venture={v} />}
    </main>
  )
}
