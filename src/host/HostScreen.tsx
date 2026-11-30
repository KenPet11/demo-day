import { ArrowDown, ArrowUp, Eye, EyeOff, MonitorUp, Shuffle, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Face, LiveDot, Mark, useNow } from '@/components/bits'
import { hostApi, type Fail, type HostState, type HostVenture, type PrizeKey, type Totals } from '@/lib/api'
import { clock, pad2, roundWord, usd, usdShort } from '@/lib/format'
import { hostSession } from '@/lib/host'
import { PRIZE_ORDER, PRIZES } from '@/lib/prizes'
import { go } from '@/lib/router'
import { cn } from '@/lib/utils'

// The host screen: Kendyl's, and Étienne's while she presents. Every tap here changes what the room sees.
const BTN = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-control px-5 py-2.5 text-center text-body font-semibold transition-colors disabled:opacity-50'
const PRIMARY = `${BTN} bg-cta text-cta-ink active:bg-cta-press`
const QUIET = `${BTN} border border-line-strong text-ink active:bg-surface-2`
const CARD = 'rounded-card border border-line bg-surface p-4 sm:p-5'
const FIELD = 'h-12 w-full min-w-0 rounded-control border border-line-strong bg-bg px-4 text-body text-ink placeholder:text-ink-muted'

type Act = (run: () => Promise<{ ok: true } | Fail>) => Promise<boolean>
type Ctx = { s: HostState; h: string; act: Act; busy: boolean; now: number }
type Tab = 'start' | 'rounds' | 'pitches' | 'awards'
const TABS: { id: Tab; label: string }[] = [{ id: 'start', label: 'Start' }, { id: 'rounds', label: 'Rounds' }, { id: 'pitches', label: 'Pitches' }, { id: 'awards', label: 'Awards' }]

/** A tap that cannot be undone asks for a second tap. */
function Confirm({ label, again, onConfirm, className, disabled }: { label: ReactNode; again: string; onConfirm: () => void; className?: string; disabled?: boolean }) {
  const [armed, setArmed] = useState(false)
  useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(false), 4000); return () => clearTimeout(t) }, [armed])
  return (
    <button disabled={disabled} onClick={() => { if (armed) { setArmed(false); onConfirm() } else setArmed(true) }}
      className={cn(className, armed && 'border-transparent bg-bad text-bg')}>{armed ? again : label}</button>
  )
}

function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className={cn('relative h-8 w-14 shrink-0 rounded-pill border-[1.5px] transition-colors disabled:opacity-50', on ? 'border-money bg-money' : 'border-line-strong bg-transparent')}>
      <span className={cn('absolute top-[3px] size-[23px] rounded-full transition-all', on ? 'left-[27px] bg-money-ink' : 'left-[3px] bg-ink-muted')} />
    </button>
  )
}

function Pill({ tone, children }: { tone: 'live' | 'done' | 'idle'; children: ReactNode }) {
  return (
    <span className={cn('inline-flex items-center gap-2 whitespace-nowrap rounded-pill px-2.5 py-1 text-micro font-semibold',
      tone === 'live' ? 'bg-money-wash text-money' : tone === 'done' ? 'bg-surface-2 text-ink-soft' : 'bg-surface-2 text-ink-muted')}>
      {tone === 'live' && <LiveDot />}{children}
    </span>
  )
}

/** In words, what the room is looking at right now. */
function onBoard(s: HostState, now: number): string {
  const scene = s.stage.scene ?? 'welcome'
  if (scene === 'round') {
    const r = s.rounds.find((x) => x.round === s.stage.round)
    const name = `Round ${roundWord(s.stage.round ?? 1)}`
    if (!r?.opens_at) return `${name}, waiting to start`
    const left = r.closes_at ? Date.parse(r.closes_at) - now : null
    return left !== null && left > 0 ? `${name}, ${clock(left)} left` : `${name}, locked`
  }
  if (scene === 'pitch' && s.stage.pitch) {
    const v = s.ventures.find((x) => x.n === s.stage.pitch!.n)
    const p = s.stage.pitch
    const left = p.ends_at ? Date.parse(p.ends_at) - now : null
    const what = p.phase === 'up' ? 'clock not started' : `${p.phase === 'pitch' ? 'pitch' : 'questions'}, ${left !== null && left > 0 ? `${clock(left)} left` : 'time is up'}`
    return `${v?.name ?? 'A pitcher'}, ${what}`
  }
  if (scene === 'practice') return s.practice?.bet ? 'Your practice bet' : 'Practice, waiting for your bet'
  if (scene === 'lineup') return 'Who pitches'
  if (scene === 'awards') {
    const cur = s.prizes.current
    if (!cur) return 'The awards title'
    if (cur === 'all') return 'All the winners'
    const p = s.prizes.prizes.find((x) => x.key === cur)
    return `${PRIZES[cur].title}, ${p?.status === 'revealed' ? 'winner showing' : 'winner held back'}`
  }
  return 'The welcome'
}

export function HostScreen({ routeKey }: { routeKey?: string }) {
  const [h, setH] = useState<string | null>(null)
  const [phase, setPhase] = useState<'checking' | 'ask' | 'ready'>('checking')
  const [s, setS] = useState<HostState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [offline, setOffline] = useState(false)
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState<Tab>(() => (TABS.find((t) => t.id === hostSession.tab)?.id ?? 'start'))
  const now = useNow(500)

  // The host link carries the key once; after that this browser remembers it and the address bar is clean.
  useEffect(() => {
    let dead = false
    ;(async () => {
      const candidate = routeKey ?? hostSession.key
      if (routeKey) history.replaceState(history.state, '', '#/host')
      if (!candidate) { setPhase('ask'); return }
      const r = await hostApi.state(candidate)
      if (dead) return
      if (r.ok) { hostSession.key = candidate; setH(candidate); setS(r); setPhase('ready'); return }
      if (r.code === 'host') { if (hostSession.key === candidate) hostSession.key = null; setError(routeKey ? 'That host link did not open. Type the host key.' : null); setPhase('ask'); return }
      if (hostSession.key === candidate) { setH(candidate); setOffline(true); setPhase('ready') } else { setError(r.message); setPhase('ask') }
    })()
    return () => { dead = true }
  }, [routeKey])

  const refresh = useCallback(async () => {
    if (!h) return
    const r = await hostApi.state(h)
    if (r.ok) { setS(r); setOffline(false) } else if (r.code === 'host') { hostSession.key = null; setH(null); setS(null); setPhase('ask') } else setOffline(true)
  }, [h])

  useEffect(() => {
    if (phase !== 'ready') return
    const id = setInterval(() => { if (document.visibilityState === 'visible') void refresh() }, 2500)
    const back = () => { if (document.visibilityState === 'visible') void refresh() }
    document.addEventListener('visibilitychange', back)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', back) }
  }, [phase, refresh])

  useEffect(() => { if (!error) return; const t = setTimeout(() => setError(null), 7000); return () => clearTimeout(t) }, [error])

  const act = useCallback<Act>(async (run) => {
    setBusy(true); setError(null)
    const r = await run()
    if (!r.ok) setError(r.code === 'offline' || r.code === 'busy' ? 'That tap did not reach Demo Day. Check the connection and tap again.' : r.message)
    await refresh()
    setBusy(false)
    return r.ok
  }, [refresh])

  if (phase === 'checking') return <div className="flex min-h-dvh items-center justify-center" role="status" aria-label="Opening the host screen"><Mark className="size-12 animate-pulse" /></div>
  if (phase === 'ask' || !h) return <KeyBox error={error} onOpen={(key, state) => { hostSession.key = key; setH(key); setS(state); setError(null); setPhase('ready') }} />

  const pick = (t: Tab) => { setTab(t); hostSession.tab = t; window.scrollTo(0, 0) }
  const ctx: Ctx | null = s ? { s, h, act, busy, now } : null
  // the tab whose controls put the current scene on the board carries a dot
  const scene = s?.stage.scene ?? 'welcome'
  const boardTab: Tab = scene === 'round' ? 'rounds' : scene === 'lineup' || scene === 'pitch' ? 'pitches' : scene === 'awards' ? 'awards' : 'start'

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-24" data-testid="host">
      <header className="flex h-14 items-center justify-between gap-3">
        <span className="flex items-center gap-2.5"><Mark className="size-7" /><span className="text-lead font-semibold tracking-tight">Host</span></span>
        <a href="#/board" target="_blank" rel="noreferrer" className="flex items-center gap-2 rounded-pill border border-line-strong bg-surface px-3.5 py-1.5 text-small font-medium text-ink">
          <MonitorUp className="size-4" aria-hidden="true" /> Open the board
        </a>
      </header>

      <div className="sticky top-0 z-30 -mx-4 border-b border-line bg-bg px-4 pb-3 pt-1">
        <p className="flex items-baseline gap-2 text-small" data-testid="on-board">
          <span className="shrink-0 text-ink-muted">On the board</span>
          <span className="min-w-0 truncate font-semibold text-ink">{s ? onBoard(s, now) : 'Loading'}</span>
        </p>
        <div role="tablist" aria-label="Part of the day" className="mt-2.5 flex rounded-pill border border-line-strong bg-surface p-1">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => pick(t.id)} data-tab={t.id}
              className={cn('flex flex-1 items-center justify-center gap-1.5 rounded-pill py-2 text-small font-semibold transition-colors', tab === t.id ? 'bg-ink text-bg' : 'text-ink-muted')}>
              {t.label}{s && boardTab === t.id && <span className="size-1.5 rounded-full bg-live" aria-label="on the board now" />}
            </button>
          ))}
        </div>
        {error && <p role="alert" data-testid="host-error" className="mt-2.5 rounded-control bg-bad px-3.5 py-2 text-small font-semibold text-bg">{error}</p>}
        {offline && !error && <p role="status" className="mt-2.5 rounded-control border border-line-strong px-3.5 py-2 text-small text-ink-soft">No connection. What you see may be old; taps will not go through.</p>}
      </div>

      {!ctx ? <div className="mt-5 h-64 animate-pulse rounded-card bg-surface" /> : (
        <main className="mt-5 space-y-4">
          {tab === 'start' && <StartTab {...ctx} />}
          {tab === 'rounds' && <><RoundCard {...ctx} r={1} /><RoundCard {...ctx} r={2} /><BoardCard {...ctx} /></>}
          {tab === 'pitches' && <PitchesTab {...ctx} />}
          {tab === 'awards' && <AwardsTab {...ctx} />}
        </main>
      )}
    </div>
  )
}

function KeyBox({ error, onOpen }: { error: string | null; onOpen: (key: string, s: HostState) => void }) {
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(error)
  async function submit(e: FormEvent) {
    e.preventDefault()
    const key = value.trim()
    if (!key || busy) return
    setBusy(true); setMsg(null)
    const r = await hostApi.state(key)
    setBusy(false)
    if (r.ok) onOpen(key, r); else setMsg(r.code === 'host' ? 'That is not the host key.' : r.message)
  }
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-6 pt-[18vh]">
      <Mark className="size-12" />
      <h1 className="display mt-7 text-hero">Host</h1>
      <p className="mt-3 max-w-[32ch] text-lead text-ink-soft">This screen runs the room. It opens with the host key.</p>
      <form onSubmit={submit} className="mt-10 space-y-3" noValidate>
        <label htmlFor="hk" className="block text-small text-ink-muted">Host key</label>
        <input id="hk" type="password" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={value}
          onChange={(e) => { setValue(e.target.value); setMsg(null) }} className="h-13 w-full rounded-control border border-line-strong bg-surface px-4 text-lead text-ink" />
        {msg && <p role="alert" className="text-small text-bad">{msg}</p>}
        <button type="submit" disabled={busy || !value.trim()} className="h-13 w-full rounded-control bg-cta text-lead font-semibold text-cta-ink active:bg-cta-press disabled:opacity-50">{busy ? 'Opening' : 'Open the host screen'}</button>
      </form>
      <button onClick={() => go('')} className="mt-8 self-start text-small text-ink-muted underline underline-offset-4">Not the host? Go to the guide</button>
    </main>
  )
}

// ------------------------------------------------------------------------------------------------ Start
function StartTab({ s, h, act, busy }: Ctx) {
  const bet = s.practice?.bet
  const here = s.judges.filter((j) => j.present)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  return (
    <>
      <section className={CARD} data-testid="practice-card">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lead font-semibold tracking-tight">Kickoff practice</h2>
          {s.practice ? <Pill tone="live">On</Pill> : <Pill tone="idle">Off</Pill>}
        </div>
        {!s.practice ? (
          <>
            <p className="mt-1.5 text-small text-ink-muted">You make one practice bet on this phone and the room watches it land. It does not count.</p>
            <button disabled={busy} onClick={() => act(() => hostApi.practice(h, 'on'))} className={cn(PRIMARY, 'mt-4 w-full')} data-testid="practice-on">Start practice</button>
            <p className="mt-2 text-small text-ink-muted">The board will say it is waiting for your bet.</p>
          </>
        ) : (
          <>
            <p className="mt-1.5 text-small text-ink-soft">{bet ? <>On the board: <span className="font-semibold text-ink">{bet.who} backed {bet.name} with {usd(bet.amount)}</span>.</> : 'The board is waiting for your bet.'}</p>
            <button onClick={() => { hostSession.practice = true; go('') }} className={cn(PRIMARY, 'mt-4 w-full')} data-testid="practice-go">{bet ? 'Make another practice bet' : 'Make the practice bet'}</button>
            <p className="mt-2 text-small text-ink-muted">Opens the app on this phone as a guest sees it. Pick a venture, say why, send.</p>
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <button disabled={busy || !bet} onClick={() => act(() => hostApi.practice(h, 'clear'))} className={QUIET} data-testid="practice-clear">Clear the bet</button>
              <button disabled={busy} onClick={() => act(() => hostApi.practice(h, 'off'))} className={QUIET} data-testid="practice-off">End practice</button>
            </div>
          </>
        )}
      </section>

      <section className={CARD} data-testid="judges-card">
        <h2 className="text-lead font-semibold tracking-tight">Judges</h2>
        <p className="mt-1.5 text-small text-ink-muted">
          {here.length ? <><span className="font-semibold text-ink">{here.length} here, {usdShort(here[0].share)} each</span> from the panel’s $20M.</> : 'Nobody is marked here. The panel’s $20M splits among the judges who are.'}
        </p>
        <ul className="mt-3 divide-y divide-line">
          {s.judges.map((j) => (
            <li key={j.name} className="py-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className={cn('truncate text-body font-medium', j.present ? 'text-ink' : 'text-ink-muted line-through')}>{j.name}</p>
                  <button onClick={() => { setRenaming(renaming === j.name ? null : j.name); setNewName('') }} className="py-1 text-small text-ink-muted underline underline-offset-4">Replace this judge</button>
                </div>
                <div className="flex items-center gap-2.5">
                  <span className="text-small text-ink-muted">{j.present ? 'Here' : 'Not here'}</span>
                  <Switch on={j.present} disabled={busy} label={`${j.name} is here`} onChange={(on) => act(() => hostApi.present(h, j.name, on))} />
                </div>
              </div>
              {renaming === j.name && (
                <>
                  <form className="mt-3 flex gap-2" onSubmit={async (e) => { e.preventDefault(); if (await act(() => hostApi.judge(h, j.name, newName))) setRenaming(null) }}>
                    <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="The new judge’s name" aria-label={`Who replaces ${j.name}`} className={FIELD} />
                    <button type="submit" disabled={busy || newName.trim().length < 2} className={cn(PRIMARY, 'shrink-0')}>Save</button>
                  </form>
                  <p className="mt-2 text-small text-ink-muted">They use {j.name.split(' ')[0]}’s link and get the same share.</p>
                </>
              )}
            </li>
          ))}
        </ul>
        {s.judges.some((j) => j.placed > 0) && <p className="text-small text-ink-soft">Judges have placed money. Changing who is here re-splits every share.</p>}
      </section>

      <section className={CARD}>
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-lead font-semibold tracking-tight">Students need their own link</h2>
            <p className="mt-1.5 text-small text-ink-muted">{s.students_by_link ? 'On now. A student’s $1M opens only from their own link.' : 'Off now. A student can also pick their name from the list.'}</p>
          </div>
          <Switch on={s.students_by_link} disabled={busy} label="Students come in only by their own link" onChange={(on) => act(() => hostApi.linkOnly(h, on))} />
        </div>
      </section>

      <p className="px-1 text-small text-ink-muted" data-testid="counts">
        In the app now: {s.counts.students} students, {s.counts.guests} {s.counts.guests === 1 ? 'guest' : 'guests'}. {s.counts.bets === 0 ? 'No bets yet.' : `${s.counts.bets} ${s.counts.bets === 1 ? 'bet' : 'bets'} from ${s.counts.backers} ${s.counts.backers === 1 ? 'person' : 'people'}.`}
      </p>
    </>
  )
}

// ------------------------------------------------------------------------------------------------ Rounds
function RoundCard({ s, h, act, busy, now, r }: Ctx & { r: 1 | 2 }) {
  const [minutes, setMinutes] = useState(22)
  const round = s.rounds.find((x) => x.round === r)
  const started = !!round?.opens_at
  const left = round?.closes_at ? Date.parse(round.closes_at) - now : null
  const live = started && (left === null || left > 0)
  const name = `Round ${roundWord(r)}`
  const onScreen = s.stage.scene === 'round' && s.stage.round === r
  // round two waits for round one: never two clocks at once, and never the big button on the wrong round
  const first = s.rounds.find((x) => x.round === 1)
  const firstLive = r === 2 && !!first?.opens_at && (!first.closes_at || Date.parse(first.closes_at) > now)
  const firstNotRun = r === 2 && !first?.opens_at
  const start = () => act(() => hostApi.round(h, r, 'start', minutes))
  return (
    <section className={CARD} data-testid={`round-${r}`}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lead font-semibold tracking-tight">{name}</h2>
        {live ? <Pill tone="live">Live</Pill> : started ? <Pill tone="done">Locked</Pill> : <Pill tone="idle">Not started</Pill>}
      </div>
      <p className="mt-1 text-small text-ink-muted">{r === 1 ? 'Odd-numbered ventures demo. Everyone else walks and invests.' : 'Even-numbered ventures demo. Everyone else walks and invests.'}</p>

      {!started && (
        <>
          <div className="mt-4 flex items-center justify-between rounded-control border border-line-strong px-2 py-1.5">
            <button onClick={() => setMinutes((m) => Math.max(1, m - 1))} aria-label="One minute less" className="size-11 rounded-full text-title text-ink active:bg-surface-2">−</button>
            <span className="num text-lead font-semibold" data-testid={`minutes-${r}`}>{minutes} {minutes === 1 ? 'minute' : 'minutes'}</span>
            <button onClick={() => setMinutes((m) => Math.min(60, m + 1))} aria-label="One minute more" className="size-11 rounded-full text-title text-ink active:bg-surface-2">+</button>
          </div>
          {firstLive ? (
            <button disabled className={cn(QUIET, 'mt-3 w-full')} data-testid={`start-${r}`}>Start {name.toLowerCase()}</button>
          ) : firstNotRun ? (
            <Confirm disabled={busy} label={`Start ${name.toLowerCase()}`} again="Round one has not run. Tap again to start" onConfirm={start} className={cn(QUIET, 'mt-3 w-full')} />
          ) : (
            <button disabled={busy} onClick={start} className={cn(PRIMARY, 'mt-3 w-full')} data-testid={`start-${r}`}>Start {name.toLowerCase()}</button>
          )}
          <p className="mt-2 text-small text-ink-muted">{firstLive ? 'Opens when round one is locked.' : 'Starts the countdown on every phone and puts it on the board. Investing locks itself at zero.'}</p>
        </>
      )}

      {live && (
        <>
          <p className="num display mt-4 text-hero text-money" data-testid={`clock-${r}`}>{left === null ? 'Open' : clock(left)}</p>
          <div className="mt-4 grid grid-cols-2 gap-2.5">
            <button disabled={busy} onClick={() => act(() => hostApi.round(h, r, 'extend', 1))} className={QUIET} data-testid={`extend-${r}`}>Add 1 minute</button>
            <Confirm disabled={busy} label="Lock now" again="Tap again to lock" onConfirm={() => act(() => hostApi.round(h, r, 'stop'))} className={QUIET} />
          </div>
        </>
      )}

      {started && !live && (
        <>
          <p className="mt-4 text-body text-ink-soft">Investing is closed.</p>
          <button disabled={busy} onClick={() => act(() => hostApi.round(h, r, 'extend', 2))} className={cn(QUIET, 'mt-4 w-full')}>Reopen for 2 minutes</button>
          <Confirm disabled={busy} label="Start this round over (keeps every bet)" again="Tap again to start it over" onConfirm={() => act(() => hostApi.round(h, r, 'reset'))}
            className="-ml-3 mt-3 block rounded-pill px-3 py-2 text-small text-ink-muted underline underline-offset-4" />
        </>
      )}

      {started && !onScreen && (
        <button disabled={busy} onClick={() => act(() => hostApi.stage(h, 'round', r))} className={cn(QUIET, 'mt-3 w-full')}>Put this clock on the board</button>
      )}
    </section>
  )
}

function BoardCard({ s, h, act, busy }: Ctx) {
  return (
    <section className={CARD}>
      <h2 className="text-lead font-semibold tracking-tight">Between things</h2>
      <p className="mt-1.5 text-small text-ink-muted">The board follows your taps. To clear it, put the welcome back up.</p>
      <button disabled={busy || (s.stage.scene ?? 'welcome') === 'welcome'} onClick={() => act(() => hostApi.stage(h, 'welcome'))} className={cn(QUIET, 'mt-3 w-full')} data-testid="stage-welcome">Put the welcome on the board</button>
    </section>
  )
}

// ------------------------------------------------------------------------------------------------ Pitches
function useTotals(h: string, on: boolean) {
  const [totals, setTotals] = useState<Totals['ventures'] | null>(null)
  useEffect(() => {
    if (!on) { setTotals(null); return }
    let dead = false
    const load = async () => { const r = await hostApi.totals(h); if (!dead && r.ok) setTotals(r.ventures) }
    void load()
    const id = setInterval(load, 5000)
    return () => { dead = true; clearInterval(id) }
  }, [h, on])
  return totals
}

function CountToggle({ on, set }: { on: boolean; set: (on: boolean) => void }) {
  return (
    <button onClick={() => set(!on)} className="flex items-center gap-2 text-small font-semibold text-money" data-testid="count-toggle">
      {on ? <EyeOff className="size-4 shrink-0" aria-hidden="true" /> : <Eye className="size-4 shrink-0" aria-hidden="true" />}{on ? 'Hide the secret count' : 'Show the secret count. Never on a projected screen.'}
    </button>
  )
}

function PitchesTab(ctx: Ctx) {
  const { s, h, act, busy, now } = ctx
  const live = useMemo(() => s.ventures.filter((v) => v.pitching).sort((a, b) => (a.pitch_order ?? 0) - (b.pitch_order ?? 0)).map((v) => v.n), [s.ventures])
  const [draft, setDraftState] = useState<number[]>(() => hostSession.pitchers ?? live)
  const setDraft = (ns: number[]) => { setDraftState(ns); hostSession.pitchers = ns }
  // when the announced list changes (the other host announced, or the day was reset), this screen follows it
  const liveKey = live.join(',')
  const [seenLive, setSeenLive] = useState(liveKey)
  useEffect(() => { if (liveKey !== seenLive) { setSeenLive(liveKey); setDraftState(live); hostSession.pitchers = null } }, [liveKey, seenLive, live])
  const announced = draft.length === live.length && draft.every((n, i) => n === live[i])
  const [q, setQ] = useState('')
  const [count, setCount] = useState(false)
  const totals = useTotals(h, count)
  const byN = useMemo(() => new Map(s.ventures.map((v) => [v.n, v])), [s.ventures])
  const needle = q.trim().toLowerCase()
  const pool = useMemo(() => {
    const open = s.ventures.filter((v) => !v.feedback_only && !draft.includes(v.n) && (!needle || `${v.name} ${v.builder ?? ''} ${v.n} ${pad2(v.n)}`.toLowerCase().includes(needle)))
    if (!totals) return needle ? open.slice(0, 8) : []
    const room = new Map(totals.map((t) => [t.n, t]))
    return open.sort((a, b) => (room.get(b.n)?.room ?? 0) - (room.get(a.n)?.room ?? 0)).slice(0, needle ? 8 : 10)
  }, [s.ventures, draft, needle, totals])
  const room = useMemo(() => new Map((totals ?? []).map((t) => [t.n, t])), [totals])
  // someone looking for the auditor's venture is told why it is not on offer
  const barred = needle ? s.ventures.filter((v) => v.feedback_only && `${v.name} ${v.builder ?? ''} ${v.n} ${pad2(v.n)}`.toLowerCase().includes(needle)) : []
  const move = (i: number, d: -1 | 1) => { const next = [...draft]; const j = i + d; if (j < 0 || j >= next.length) return; [next[i], next[j]] = [next[j], next[i]]; setDraft(next) }
  const shuffle = () => { const next = [...draft]; for (let i = next.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [next[i], next[j]] = [next[j], next[i]] } setDraft(next) }

  const r3 = s.rounds.find((x) => x.round === 3)
  const r3left = r3?.closes_at ? Date.parse(r3.closes_at) - now : null
  const r3open = !!r3?.opens_at && (r3left === null || r3left > 0)
  const cur = s.stage.pitch
  const curIndex = cur ? live.indexOf(cur.n) : -1
  const next = live[curIndex + 1]
  const pleft = cur?.ends_at ? Date.parse(cur.ends_at) - now : null

  return (
    <>
      <section className={CARD} data-testid="pitchers-card">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lead font-semibold tracking-tight">Who pitches</h2>
          {draft.length === 0 ? <Pill tone="idle">Nobody yet</Pill> : announced ? <Pill tone="done">Announced</Pill> : <Pill tone="idle">Not announced</Pill>}
        </div>
        <p className="mt-1.5 text-small text-ink-muted">{announced && draft.length > 0 ? 'The room has this list. A change here stays private until you announce again.' : 'Build the list here. Nobody sees it until you announce it. Up to eight, in the order they pitch.'}</p>
        {draft.length > 0 && (
          <ol className="mt-3 divide-y divide-line" data-testid="draft">
            {draft.map((n, i) => {
              const v = byN.get(n)
              return (
                <li key={n} className="flex items-center gap-3 py-2.5">
                  <span className="num w-6 shrink-0 text-lead font-semibold text-money">{i + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-body font-medium leading-snug text-ink [overflow-wrap:anywhere]">{v?.name ?? `Venture ${n}`}</span>
                    <span className="block truncate text-small text-ink-muted">{v?.builder}</span>
                  </span>
                  <button onClick={() => move(i, -1)} disabled={i === 0} aria-label="Earlier" className="flex size-11 shrink-0 items-center justify-center rounded-full text-ink active:bg-surface-2 disabled:opacity-30"><ArrowUp className="size-5" /></button>
                  <button onClick={() => move(i, 1)} disabled={i === draft.length - 1} aria-label="Later" className="flex size-11 shrink-0 items-center justify-center rounded-full text-ink active:bg-surface-2 disabled:opacity-30"><ArrowDown className="size-5" /></button>
                  <button onClick={() => setDraft(draft.filter((x) => x !== n))} aria-label={`Take ${v?.name ?? 'this venture'} off the list`} className="flex size-11 shrink-0 items-center justify-center rounded-full text-ink-muted active:bg-surface-2"><X className="size-5" /></button>
                </li>
              )
            })}
          </ol>
        )}
        {!announced && (
          <button disabled={busy} onClick={async () => { if (await act(() => hostApi.pitching(h, draft))) await act(() => hostApi.stage(h, 'lineup')) }} className={cn(PRIMARY, 'mt-3 w-full')} data-testid="announce">
            {draft.length ? `Announce ${draft.length === 1 ? 'this pitcher' : `these ${draft.length}`} on the board` : 'Clear the pitch list'}
          </button>
        )}
        {announced && draft.length > 0 && s.stage.scene !== 'lineup' && (
          <button disabled={busy} onClick={() => act(() => hostApi.stage(h, 'lineup'))} className={cn(QUIET, 'mt-3 w-full')}>Put the list on the board</button>
        )}
        {draft.length > 1 && <button onClick={shuffle} className="mt-3 flex items-center gap-2 py-1 text-small font-semibold text-money"><Shuffle className="size-4" aria-hidden="true" />Shuffle the order</button>}
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Add by number or name" aria-label="Add a venture by its number or name" className={cn(FIELD, 'mt-3')} data-testid="pitcher-search" />
        {barred.map((v) => <p key={v.n} className="mt-2 text-small text-ink-soft" data-testid="barred">{v.name} is not in the final pitches: {(v.builder ?? '').split(' ')[0]} is auditing the course.</p>)}
        <div className="mt-3"><CountToggle on={count} set={setCount} /></div>
        {count && pool.length > 0 && <p className="mt-3 text-small text-ink-soft">The room’s money so far, most first.</p>}
        {pool.length > 0 && (
          <ul className="mt-2 divide-y divide-line rounded-card border border-line">
            {pool.map((v) => (
              <li key={v.n}>
                <button disabled={draft.length >= 8} onClick={() => { setDraft([...draft, v.n]); setQ('') }} data-add={v.n} className="flex min-h-14 w-full items-center gap-3 px-3.5 py-2.5 text-left disabled:opacity-40">
                  <span className="min-w-0 flex-1"><span className="block text-body leading-snug text-ink [overflow-wrap:anywhere]">{v.name}</span><span className="block truncate text-small text-ink-muted">Venture {pad2(v.n)}, {v.builder}</span></span>
                  {room.get(v.n) && <span className="num shrink-0 text-small font-semibold text-ink">{usdShort(room.get(v.n)!.room)}</span>}
                  <span className="shrink-0 text-small font-semibold text-money">Add</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={CARD} data-testid="judges-money">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lead font-semibold tracking-tight">The judges’ money</h2>
          {r3open ? <Pill tone="live">Open</Pill> : r3?.opens_at ? <Pill tone="done">Locked</Pill> : <Pill tone="idle">Not open</Pill>}
        </div>
        <ul className="mt-2 space-y-1">
          {s.judges.filter((j) => j.present).map((j) => (
            <li key={j.name} className="flex justify-between gap-3 text-small"><span className="truncate text-ink-soft">{j.name}</span><span className="num shrink-0 text-ink-muted">{usdShort(j.placed)} of {usdShort(j.share)} placed</span></li>
          ))}
        </ul>
        {!r3?.opens_at ? (
          <button disabled={busy || live.length === 0} onClick={() => act(() => hostApi.round(h, 3, 'start', null))} className={cn(PRIMARY, 'mt-4 w-full')} data-testid="judges-open">Open the judges’ money</button>
        ) : r3open ? (
          <Confirm disabled={busy} label="Lock the judges’ money" again="Tap again to lock" onConfirm={() => act(() => hostApi.round(h, 3, 'stop'))} className={cn(QUIET, 'mt-4 w-full')} />
        ) : (
          <div className="mt-4 grid grid-cols-2 gap-2.5">
            <button disabled={busy} onClick={() => act(() => hostApi.round(h, 3, 'extend', 5))} className={QUIET}>Reopen for 5 minutes</button>
            <Confirm disabled={busy} label="Set back to not open" again="Tap again to set it back" onConfirm={() => act(() => hostApi.round(h, 3, 'reset'))} className={QUIET} />
          </div>
        )}
        <p className="mt-2 text-small text-ink-muted">{live.length === 0 ? 'Announce who pitches first.' : r3open ? 'Judges back the ventures that pitch. Their money stays open until you lock it.' : r3?.opens_at ? 'The judges’ bets are final.' : 'Open it when the first pitch starts. Judges back the ventures that pitch.'}</p>
      </section>

      {live.length > 0 && (
        <section className={CARD} data-testid="stage-card">
          <h2 className="text-lead font-semibold tracking-tight">On stage</h2>
          <p className="mt-1.5 text-small text-ink-muted">Three minutes to pitch, three for questions. The board shows the card and the clock.</p>
          <ol className="mt-3 divide-y divide-line">
            {live.map((n, i) => {
              const v = byN.get(n) as HostVenture | undefined
              const on = cur?.n === n
              return (
                <li key={n} className={cn('py-3', on && '-mx-4 bg-money-wash px-4 sm:-mx-5 sm:px-5')} data-pitcher={n}>
                  <div className="flex items-center gap-3">
                    <span className="num w-6 shrink-0 text-lead font-semibold text-money">{i + 1}</span>
                    <Face src={v?.photo ?? null} name={v?.builder ?? null} className="size-10 text-small" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-body font-semibold leading-snug text-ink [overflow-wrap:anywhere]">{v?.name}</span>
                      <span className="block truncate text-small text-ink-muted">{v?.builder}</span>
                    </span>
                    {on ? (
                      <span className="num shrink-0 text-lead font-semibold text-money" data-testid="pitch-clock">{cur!.phase === 'up' ? '3:00' : pleft !== null && pleft > 0 ? clock(pleft) : 'Time'}</span>
                    ) : (
                      <button disabled={busy} onClick={() => act(() => hostApi.pitch(h, n, 'up'))} className="shrink-0 rounded-pill border border-line-strong px-3.5 py-2.5 text-small font-semibold text-ink">Show card</button>
                    )}
                  </div>
                  {on && (
                    <div className="mt-3 grid grid-cols-2 gap-2.5">
                      <button disabled={busy} onClick={() => act(() => hostApi.pitch(h, n, 'pitch'))} className={cur!.phase === 'up' ? PRIMARY : QUIET} data-testid="pitch-start">{cur!.phase === 'pitch' ? 'Restart the pitch' : 'Start the pitch'}</button>
                      <button disabled={busy} onClick={() => act(() => hostApi.pitch(h, n, 'questions'))} className={cur!.phase === 'pitch' ? PRIMARY : QUIET} data-testid="pitch-questions">{cur!.phase === 'questions' ? 'Restart questions' : 'Start questions'}</button>
                    </div>
                  )}
                </li>
              )
            })}
          </ol>
          <div className="mt-3 grid gap-2.5">
            {next !== undefined && <button disabled={busy} onClick={() => act(() => hostApi.pitch(h, next, 'up'))} className={cur?.phase === 'questions' || !cur ? PRIMARY : QUIET} data-testid="pitch-next">{cur ? 'Next' : 'First up'}: {byN.get(next)?.name}</button>}
            {cur && <button disabled={busy} onClick={() => act(() => hostApi.pitch(h, cur.n, 'off'))} className={QUIET}>Put the list back on the board</button>}
          </div>
        </section>
      )}
    </>
  )
}

// ------------------------------------------------------------------------------------------------ Awards
function AwardsTab(ctx: Ctx) {
  const { s, h, act, busy } = ctx
  const [count, setCount] = useState(false)
  const totals = useTotals(h, count)
  const anyOpen = s.rounds.some((r) => r.open)
  const revealed = s.prizes.prizes.filter((p) => p.status === 'revealed').length
  // the prizes go out in this order; the next one to give carries the gold button
  const nextUp = PRIZE_ORDER.find((k) => s.prizes.prizes.find((p) => p.key === k)?.status !== 'revealed')
  return (
    <>
      <section className={CARD}>
        <h2 className="text-lead font-semibold tracking-tight">The reveal</h2>
        <p className="mt-1.5 text-small text-ink-muted">Nothing reaches the board until you tap. Each prize takes two taps: its name, then its winner.</p>
        {anyOpen && <p className="mt-3 rounded-control border border-line-strong px-3.5 py-2.5 text-small text-ink-soft">A round is still open. Lock it before the top prize: the count is not final.</p>}
        <button disabled={busy} onClick={() => act(() => hostApi.prize(h, null, 'title'))} className={cn(QUIET, 'mt-3 w-full')} data-testid="awards-title">Put “The awards” on the board</button>
      </section>

      {PRIZE_ORDER.map((key, i) => <PrizeCard key={key} {...ctx} prize={key} place={i + 1} next={key === nextUp} leader={key === 'judgment' && totals && totals[0]?.total > 0 ? totals.filter((t) => t.total === totals[0].total).map((t) => `${t.name}, ${usd(t.total)}`).join(' and ') : null} />)}

      <section className={CARD}>
        <button disabled={busy || revealed === 0} onClick={() => act(() => hostApi.prize(h, null, 'all'))} className={cn(revealed === 3 ? PRIMARY : QUIET, 'w-full')} data-testid="awards-all">Show every winner together</button>
        <p className="mt-2 text-small text-ink-muted">For the photo, once the prizes are out.</p>
      </section>

      <section className={CARD} data-testid="count-card">
        <h2 className="text-lead font-semibold tracking-tight">The count</h2>
        <p className="mt-1.5 text-small text-ink-muted">Every venture’s money, most first.</p>
        <div className="mt-3"><CountToggle on={count} set={setCount} /></div>
        {count && totals && (
          <ol className="mt-3 divide-y divide-line" data-testid="count-list">
            {totals.map((t, i) => (
              <li key={t.n} className="flex items-start gap-3 py-2.5">
                <span className="num w-6 shrink-0 pt-0.5 text-small text-ink-muted">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-body leading-snug text-ink">{t.name}</span>
                  <span className="num mt-0.5 block text-small text-ink-muted">{t.feedback_only ? 'Takes feedback, not money' : t.total === 0 ? 'No money yet' : `${usdShort(t.room)} room, ${usdShort(t.judges)} judges`}</span>
                </span>
                {t.total > 0 && <span className="num shrink-0 text-body font-semibold text-money">{usd(t.total)}</span>}
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  )
}

function PrizeCard({ s, h, act, busy, prize, place, next, leader }: Ctx & { prize: PrizeKey; place: number; next: boolean; leader: string | null }) {
  const p = s.prizes.prizes.find((x) => x.key === prize)!
  const winners = p.winners ?? []
  const entered = prize !== 'judgment'
  const [q, setQ] = useState('')
  const [detail, setDetail] = useState(p.detail ?? '')
  const [dirty, setDirty] = useState(false)
  useEffect(() => { if (!dirty) setDetail(p.detail ?? '') }, [p.detail, dirty])
  const asSet = (list: typeof winners) => list.map((w) => (w.n !== undefined ? { n: w.n } : { name: w.name }))
  const save = (list: typeof winners, d = detail) => act(() => hostApi.prize(h, prize, 'set', asSet(list), d))
  const needle = q.trim().toLowerCase()
  const hits = needle ? s.ventures.filter((v) => !winners.some((w) => w.n === v.n) && `${v.name} ${v.builder ?? ''} ${v.n} ${pad2(v.n)}`.toLowerCase().includes(needle)).slice(0, 5) : []
  // Most Spark points is a person's prize: a student with no venture of their own is in the class too
  const mates = prize === 'spark' && needle ? (s.classmates ?? []).filter((m) => m.toLowerCase().includes(needle) && !winners.some((w) => w.name === m)) : []
  const who = (w: (typeof winners)[number]) => (prize === 'spark' ? w.builder ?? w.name : w.name)
  const canShow = !entered || winners.length > 0
  return (
    <section className={CARD} data-testid={`prize-${prize}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-micro font-semibold text-ink-muted">Prize {place} of 3</p>
          <h2 className="mt-0.5 text-lead font-semibold tracking-tight">{PRIZES[prize].title}</h2>
        </div>
        {p.status === 'revealed' ? (s.prizes.current === prize ? <Pill tone="live">Winner showing</Pill> : <Pill tone="done">Revealed</Pill>) : p.status === 'named' ? <Pill tone="live">Name showing</Pill> : <Pill tone="idle">Hidden</Pill>}
      </div>
      <p className="mt-1 text-small text-ink-muted">{PRIZES[prize].line}{prize === 'judgment' ? ' The app counts the money when you reveal the winner.' : ' You enter the winner.'}</p>

      {entered && (
        <div className="mt-3">
          {winners.length > 0 && (
            <ul className="mb-2 flex flex-wrap gap-2" data-testid={`winners-${prize}`}>
              {winners.map((w, i) => (
                <li key={i} className="flex items-center gap-2 rounded-pill bg-money-wash py-1.5 pl-3.5 pr-1.5 text-small font-semibold text-money">
                  {who(w)}
                  <button disabled={busy} onClick={() => save(winners.filter((_, j) => j !== i))} aria-label={`Remove ${who(w)}`} className="flex size-7 items-center justify-center rounded-full"><X className="size-4" /></button>
                </li>
              ))}
            </ul>
          )}
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={winners.length ? 'Add another winner for a tie' : 'Find the winner by number or name'} aria-label={`Winner of ${PRIZES[prize].title}`} className={FIELD} data-testid={`winner-search-${prize}`} />
          {needle.length >= 2 && (
            <ul className="mt-2 divide-y divide-line rounded-card border border-line">
              {hits.map((v) => (
                <li key={v.n}>
                  <button disabled={busy} onClick={() => { setQ(''); void save([...winners, { n: v.n, name: v.name }]) }} data-win={v.n} className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left">
                    <span className="num w-7 shrink-0 text-body font-semibold text-money">{pad2(v.n)}</span>
                    <span className="min-w-0 flex-1"><span className="block text-body leading-snug text-ink [overflow-wrap:anywhere]">{prize === 'spark' ? v.builder : v.name}</span><span className="block truncate text-small text-ink-muted">{prize === 'spark' ? v.name : v.builder}</span></span>
                  </button>
                </li>
              ))}
              {mates.map((m) => (
                <li key={m}>
                  <button disabled={busy} onClick={() => { setQ(''); void save([...winners, { name: m }]) }} data-mate={m} className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left">
                    <span className="w-7 shrink-0" />
                    <span className="min-w-0 flex-1"><span className="block text-body leading-snug text-ink">{m}</span><span className="block text-small text-ink-muted">In the class</span></span>
                  </button>
                </li>
              ))}
              <li>
                <button disabled={busy} onClick={() => { const name = q.trim(); setQ(''); void save([...winners, { name }]) }} className="w-full px-3.5 py-2.5 text-left text-small text-ink-soft">Not on the list? Use “{q.trim()}” as the name</button>
              </li>
            </ul>
          )}
          <label htmlFor={`detail-${prize}`} className="mt-3 block text-small text-ink-muted">{prize === 'cx' ? 'Tokens to show with the winner (optional)' : 'Spark to show with the winner (optional)'}</label>
          <div className="mt-1.5 flex gap-2">
            <input id={`detail-${prize}`} value={detail} onChange={(e) => { setDetail(e.target.value); setDirty(true) }} maxLength={60} placeholder={prize === 'cx' ? 'Leave blank, or type 14 tokens' : 'Leave blank, or type 1,240 Spark'} className={FIELD} data-testid={`detail-${prize}`} />
            {dirty && <button disabled={busy} onClick={async () => { if (await save(winners)) setDirty(false) }} className={cn(PRIMARY, 'shrink-0')}>Save</button>}
          </div>
        </div>
      )}

      {prize === 'judgment' && p.status !== 'revealed' && leader && <p className="mt-3 text-small text-ink-soft" data-testid="leader">If you reveal now: <span className="font-semibold text-ink">{leader}</span>.</p>}
      {p.status === 'revealed' && prize === 'judgment' && winners.length > 0 && (
        <p className="mt-3 text-body font-semibold text-ink">Winner: {winners.map((w) => `${w.name}, ${usd(w.total ?? 0)}`).join(' and ')}</p>
      )}
      {/* one gold button, and it steps: the prize's name, then its winner. The winner never goes out on the first tap. */}
      <div className="mt-4 grid gap-2.5">
        {p.status === 'hidden' && <button disabled={busy || !canShow} onClick={() => act(() => hostApi.prize(h, prize, 'name'))} className={next ? PRIMARY : QUIET} data-testid={`name-${prize}`}>Show the prize name</button>}
        {p.status === 'named' && <button disabled={busy || !canShow} onClick={() => act(() => hostApi.prize(h, prize, 'reveal'))} className={PRIMARY} data-testid={`reveal-${prize}`}>Reveal the winner</button>}
        {p.status === 'revealed' && s.prizes.current !== prize && <button disabled={busy} onClick={() => act(() => hostApi.prize(h, prize, 'reveal'))} className={QUIET}>Show again</button>}
        {p.status !== 'hidden' && <Confirm disabled={busy} label="Hide this prize again" again="Tap again to hide it" onConfirm={() => act(() => hostApi.prize(h, prize, 'hide'))} className="-ml-3 justify-self-start rounded-pill px-3 py-2 text-small text-ink-muted underline underline-offset-4" />}
      </div>
      {entered && winners.length === 0 && <p className="mt-2 text-small text-ink-muted">Enter the winner first.</p>}
    </section>
  )
}
