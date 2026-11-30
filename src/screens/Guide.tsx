import { useMemo, useState } from 'react'
import { useStore } from '@/app/store'
import { Face, LiveDot } from '@/components/bits'
import { ROUND_TIMES } from '@/lib/config'
import { pad2, usdShort } from '@/lib/format'
import { go } from '@/lib/router'
import { cn } from '@/lib/utils'

type Filter = 0 | 1 | 2

export function GuideScreen() {
  const { guide, account, offline } = useStore()
  const [filter, setFilter] = useState<Filter>(0)
  const [q, setQ] = useState('')
  const ventures = guide?.ventures ?? []
  const bets = useMemo(() => new Map((account?.investments ?? []).map((b) => [b.venture, b.amount])), [account])
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return ventures.filter((v) => (filter === 0 || v.round === filter) &&
      (!needle || `${v.name ?? ''} ${v.builder ?? ''} ${v.n}`.toLowerCase().includes(needle)))
  }, [ventures, filter, q])
  const updated = guide?.updated_at ? new Date(guide.updated_at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : null
  const tabs: { id: Filter; label: string; sub?: string }[] = [
    { id: 0, label: 'All' }, { id: 1, label: 'Round one', sub: ROUND_TIMES[1] }, { id: 2, label: 'Round two', sub: ROUND_TIMES[2] },
  ]

  return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-24">
      <section className="pt-8 sm:pt-12">
        <h1 className="display max-w-[16ch] text-hero">{ventures.length || 'The'} ventures, built in about 45 days.</h1>
        <p className="mt-4 max-w-[54ch] text-lead text-ink-soft">
          On Tuesday each builder runs one whole job live at their table. Walk the room, then put your money behind the judgment you would back.
        </p>
        <p className="mt-5 flex items-center gap-2 text-small text-ink-muted" data-testid="updating">
          <LiveDot />
          <span>Profiles are being updated today.{updated ? ` Last change ${updated}.` : ''}</span>
        </p>
        {offline && <p role="status" className="mt-3 rounded-control border border-line-strong bg-surface px-3 py-2 text-small text-ink-soft">You are offline. This is the last guide this phone loaded.</p>}
      </section>

      <div className="sticky top-14 z-20 -mx-4 mt-8 border-b border-line bg-bg/90 px-4 py-3 backdrop-blur-md">
        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label="Which round" className="flex rounded-pill border border-line-strong bg-surface p-1">
            {tabs.map((t) => (
              <button key={t.id} role="tab" aria-selected={filter === t.id} onClick={() => setFilter(t.id)}
                className={cn('rounded-pill px-3.5 py-1.5 text-small font-medium transition-colors', filter === t.id ? 'bg-ink text-bg' : 'text-ink-muted hover:text-ink')}>
                {t.label}{t.sub && <span className={cn('num ml-1.5 font-normal', filter === t.id ? 'opacity-70' : 'opacity-80')}>{t.sub}</span>}
              </button>
            ))}
          </div>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a venture or a builder" aria-label="Find a venture or a builder"
            className="h-10 min-w-0 flex-1 rounded-pill border border-line-strong bg-surface px-4 text-small text-ink placeholder:text-ink-muted" />
        </div>
      </div>

      <ul className="grid grid-cols-1 gap-x-10 lg:grid-cols-2" data-testid="ventures">
        {shown.map((v) => {
          const mine = bets.get(v.n)
          return (
            <li key={v.n} className="border-b border-line">
              <button onClick={() => go(`venture/${v.n}`)} className="group flex w-full items-start gap-3.5 py-4 text-left">
                <span className="num w-10 shrink-0 pt-0.5 text-[1.75rem] font-semibold leading-none text-money">{pad2(v.n)}</span>
                <Face src={v.photo} name={v.builder} className="mt-0.5 size-11 text-small" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="truncate text-lead font-semibold tracking-tight text-ink group-hover:text-money">{v.name ?? 'Name to come'}</span>
                    <span className="shrink-0 text-micro text-ink-muted">Round {v.round === 1 ? 'one' : 'two'}</span>
                  </span>
                  <span className="mt-0.5 block truncate text-small text-ink-soft">{v.builder}</span>
                  {v.objective && <span className="mt-1.5 line-clamp-2 text-small text-ink-muted">{v.objective}</span>}
                  {mine ? <span className="num mt-2 inline-block rounded-pill bg-money-wash px-2.5 py-0.5 text-micro font-semibold text-money">You backed it with {usdShort(mine)}</span> : null}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      {guide && shown.length === 0 && <p className="py-12 text-center text-ink-muted">Nothing matches. Clear the search to see every venture.</p>}
      {!guide && <ul className="mt-2 space-y-3" aria-hidden="true">{Array.from({ length: 6 }, (_, i) => <li key={i} className="h-20 animate-pulse rounded-card bg-surface" />)}</ul>}
    </main>
  )
}
