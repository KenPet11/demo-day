import { ArrowLeft, Play, SquareArrowOutUpRight } from 'lucide-react'
import { useEffect } from 'react'
import { useStore } from '@/app/store'
import { Face } from '@/components/bits'
import { useLiveRound } from '@/components/TopBar'
import type { Fact, Profile } from '@/lib/api'
import { Feedback } from '@/screens/Feedback'
import { InvestBar } from '@/screens/Invest'
import { JudgeNote } from '@/screens/JudgeNote'
import { pad2, roundWord } from '@/lib/format'
import { back, go } from '@/lib/router'
import { cn } from '@/lib/utils'

// A venture's page, for a guest or a judge with thirty seconds and a phone. What it says about the venture is written
// for them (one sentence, a few figures, nine short facts: spine/profiles/SCHEMA.md), never the builder's assignment
// text. Every label below is the schema's. A fact that is missing is simply not there, label and all.
const LABEL = 'text-small font-semibold text-ink-muted'

/** Which half of the fair this venture demos in: two bars, the lit one is its round. */
function RoundMark({ round }: { round: 1 | 2 }) {
  return (
    <span className="flex gap-1" aria-hidden="true">
      {[1, 2].map((r) => <span key={r} className={cn('h-4 w-1.5 rounded-full', r === round ? 'bg-money' : 'bg-line-strong')} />)}
    </span>
  )
}

/** One fact: a figure in gold with its caption reading straight on, or a plain line. */
function FactBody({ f, strong }: { f: Fact; strong?: boolean }) {
  return (
    <>
      {f.figure ? (
        <p className={cn('leading-snug text-ink-soft [overflow-wrap:anywhere]', strong ? 'text-lead' : 'text-body')}>
          <span className="num mr-2 text-[1.5rem] font-semibold leading-none text-money">{f.figure}</span>{f.text}
        </p>
      ) : (
        <p className={cn('leading-snug [overflow-wrap:anywhere]', strong ? 'text-lead text-ink' : 'text-body text-ink-soft')}>{f.text}</p>
      )}
      {f.why && <p className="mt-1.5 text-small leading-snug text-ink-muted [overflow-wrap:anywhere]">{f.why}</p>}
    </>
  )
}

const REST: [keyof Profile, string][] = [
  ['who_its_for', 'Who it’s for'], ['how_checked', 'How the work is checked'], ['what_it_knows', 'What it knows'],
  ['sets_apart', 'What sets it apart'], ['demand', 'Demand so far'], ['money', 'How it makes money'], ['team', 'The team it takes'],
]

function ProfileBody({ p }: { p: Profile }) {
  const numbers = (p.numbers ?? []).filter((n) => n?.value)
  const rest = REST.map(([k, label]) => [label, p[k] as Fact | null | undefined] as const).filter(([, f]) => !!f?.text)
  return (
    <>
      {numbers.length > 0 && (
        <section className="mt-8" data-testid="so-far">
          <h2 className={LABEL}>So far</h2>
          <dl className={cn('mt-2.5 grid gap-x-6 gap-y-4', numbers.length === 3 ? 'sm:grid-cols-3' : numbers.length === 2 ? 'sm:grid-cols-2' : '')}>
            {numbers.map((n, i) => (
              <div key={i} className="flex items-baseline gap-3 border-t border-line-strong pt-3 sm:block">
                <dt className="num shrink-0 text-[1.9rem] font-semibold leading-none text-money sm:text-[2.25rem]">{n.value}</dt>
                <dd className="text-small leading-snug text-ink-soft sm:mt-2">{n.caption}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {/* the pair the day's prize is about: what the AI does alone, and what a person still decides */}
      {(p.ai_alone?.text || p.person_decides?.text) && (
        <section className="mt-8 grid overflow-hidden rounded-card border border-line-strong sm:grid-cols-2" data-testid="judgment-pair">
          {p.ai_alone?.text && (
            <div className="p-4">
              <h2 className={LABEL}>The AI does on its own</h2>
              <div className="mt-2"><FactBody f={p.ai_alone} strong /></div>
            </div>
          )}
          {p.person_decides?.text && (
            <div className={cn('bg-money-wash p-4', p.ai_alone?.text && 'border-t border-line-strong sm:border-l sm:border-t-0')}>
              <h2 className="text-small font-semibold text-money">A person still decides</h2>
              <div className="mt-2"><FactBody f={p.person_decides} strong /></div>
            </div>
          )}
        </section>
      )}

      {rest.length > 0 && (
        <dl className="mt-8 grid gap-x-8 sm:grid-cols-2" data-testid="facts-grid">
          {rest.map(([label, f]) => (
            <div key={label} className="border-t border-line py-3.5">
              <dt className={LABEL}>{label}</dt>
              <dd className="mt-1.5"><FactBody f={f!} /></dd>
            </div>
          ))}
        </dl>
      )}
    </>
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
  const p = v.canvas ?? null
  const lead = p?.lead?.text?.trim() || null
  const table = p?.at_the_table?.text ? p.at_the_table : null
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
          {/* the name in the same gold as the number and the figures (her word, 2026-11-30) */}
          <h1 className="display mt-3 text-hero text-money [overflow-wrap:anywhere]" data-testid="venture-name">{v.name ?? 'Name to come'}</h1>
        </div>
        <Face src={v.photo} name={v.builder} className="size-20 text-title sm:size-24" />
      </header>

      {lead ? (
        <p className="mt-4 text-[1.1875rem] leading-snug tracking-tight text-ink [overflow-wrap:anywhere]" data-testid="lead">{lead}</p>
      ) : v.objective ? (
        <p className="mt-4 text-[1.1875rem] leading-snug tracking-tight text-ink [overflow-wrap:anywhere]" data-testid="objective">{v.objective}</p>
      ) : null}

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

      {/* what a guest sees at the builder's table, and the one big way to see more: the pitch video */}
      {(table || v.video) && (
        <section className={cn('mt-6', table && 'rounded-card border border-line-strong p-4')} data-testid="at-the-table">
          {table && (
            <>
              <h2 className={LABEL}>At the table{table.takes ? `, ${table.takes}` : ''}</h2>
              <p className="mt-2 text-lead leading-snug text-ink [overflow-wrap:anywhere]">{table.text}</p>
            </>
          )}
          {v.video && (
            <a href={v.video} target="_blank" rel="noreferrer noopener" className={cn('flex h-14 w-full items-center justify-center gap-2.5 rounded-control bg-ink text-lead font-semibold text-bg', table && 'mt-4')} data-testid="pitch-video">
              <Play className="size-5 fill-current" aria-hidden="true" /> Watch the pitch video
            </a>
          )}
        </section>
      )}

      {p && <ProfileBody p={p} />}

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
