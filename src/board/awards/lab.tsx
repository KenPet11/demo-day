import { StrictMode, useCallback, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Mark } from '@/components/bits'
import type { Awards, Card, Prize, PrizeKey, Winner } from '@/lib/api'
import { PRIZE_ORDER, PRIZES } from '@/lib/prizes'
import { AwardsStage } from './AwardsStage'
import '@/index.css'

// The awards lab: one plain page that plays the board's awards scenes on sample winners, so they can be judged
// without the live app. It feeds AwardsStage exactly what the board gets from the host's taps. Not part of the
// built app (index.html never loads it). Run it with vite.lab.config.ts.

// which venture numbers win each prize in the sample, and what the figure says
const SAMPLE: Record<PrizeKey, { ns: number[]; tie: number[]; detail?: string; total?: number; room?: number; judges?: number }> = {
  cx: { ns: [5], tie: [5, 14], detail: '14 votes' },
  spark: { ns: [12], tie: [12, 3], detail: '1,240 Spark points' },
  judgment: { ns: [9], tie: [9, 22], total: 6_450_000, room: 1_450_000, judges: 5_000_000 },
}

// with no folder of real ventures to read: invented ones, initials for faces
const MADE_UP: Card[] = Array.from({ length: 31 }, (_, i) => ({ n: i + 1, name: `Venture ${String.fromCharCode(65 + (i % 26))}${i > 25 ? i - 25 : ''}`, builder: `Builder ${i + 1}`, photo: null }))

// ?w=29 makes venture 29 the winner of whatever plays, to see any name at reveal size
const ASKED = Number(new URLSearchParams(location.search).get('w')) || null

function won(field: Card[], prize: PrizeKey, tie: boolean): Pick<Prize, 'winners' | 'detail'> {
  const s = SAMPLE[prize]
  const cards = (tie ? s.tie : ASKED ? [ASKED] : s.ns).map((n) => field.find((c) => c.n === n) ?? field[0])
  const winners: Winner[] = cards.map((c) => ({ ...c, ...(s.total ? { total: s.total, room: s.room, judges: s.judges } : {}) }))
  return { winners, detail: s.detail }
}

/** What the board holds after the host's taps: which prize is up, which are named, which are out. */
function state(field: Card[], current: Awards['current'], out: PrizeKey[], named: PrizeKey | null = null, tie: PrizeKey | null = null): Awards {
  return { current, prizes: PRIZE_ORDER.map((key) => (out.includes(key) ? { key, status: 'revealed', ...won(field, key, tie === key) } : { key, status: key === named ? 'named' : 'hidden' })) }
}

type Beat = { at: number; awards: Awards }
type Kind = 'show' | 'open' | 'all' | 'tie' | PrizeKey

/** A run of host taps, timed. `hold` is how long a prize waits between its two taps. */
function script(kind: Kind, field: Card[], hold: number): Beat[] {
  const one = (p: PrizeKey, t: number, before: PrizeKey[], tie: PrizeKey | null = null): Beat[] => [
    { at: t, awards: state(field, p, before, p) },
    { at: t + hold, awards: state(field, p, [...before, p], null, tie) },
  ]
  if (kind === 'open') return [{ at: 0, awards: state(field, null, []) }]
  if (kind === 'all') return [{ at: 0, awards: state(field, 'all', PRIZE_ORDER) }]
  if (kind === 'tie') return one('cx', 0, [], 'cx')
  if (kind !== 'show') return one(kind, 0, [])
  const gap = hold + 12000
  return [
    { at: 0, awards: state(field, null, []) },
    ...one('cx', 4000, []),
    ...one('spark', 4000 + gap, ['cx']),
    ...one('judgment', 4000 + gap * 2, ['cx', 'spark']),
    { at: 4000 + gap * 3, awards: state(field, 'all', PRIZE_ORDER) },
  ]
}

function Player({ kind, hold, field, onBack }: { kind: Kind; hold: number; field: Card[]; onBack: () => void }) {
  const [run, setRun] = useState(0)
  const [awards, setAwards] = useState<Awards | null>(null)
  const [idle, setIdle] = useState(true)
  useEffect(() => {
    const beats = script(kind, field, hold)
    setAwards(beats[0].awards)
    const ids = beats.slice(1).map((b) => window.setTimeout(() => setAwards(b.awards), b.at))
    return () => ids.forEach((id) => clearTimeout(id))
  }, [run, kind, hold, field])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onBack()
      else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); setRun((r) => r + 1) }
    }
    let timer = window.setTimeout(() => setIdle(true), 2500)
    const stir = () => { setIdle(false); clearTimeout(timer); timer = window.setTimeout(() => setIdle(true), 2500) }
    const left = () => { if (!document.fullscreenElement) onBack() }
    window.addEventListener('keydown', key)
    window.addEventListener('pointermove', stir)
    document.addEventListener('fullscreenchange', left)
    return () => { clearTimeout(timer); window.removeEventListener('keydown', key); window.removeEventListener('pointermove', stir); document.removeEventListener('fullscreenchange', left) }
  }, [onBack])
  return (
    <div className={`board${idle ? ' idle' : ''}`} data-scene="awards" data-testid="board">
      {/* the board's own header, as BoardScreen writes it: no separator between the two */}
      <div className="b-top"><span className="b-brand"><Mark /><span>Demo Day<small style={{ marginLeft: '0.6em' }}>Building AI Ventures</small></span></span></div>
      <div className="b-main" />
      <div className="b-foot" />
      {awards && <AwardsStage key={run} awards={awards} field={field} />}
      <div className="b-tools" style={{ pointerEvents: idle ? 'none' : 'auto' }}>
        <button onClick={() => setRun((r) => r + 1)}>Play again</button>
        <button onClick={onBack}>Back</button>
      </div>
    </div>
  )
}

const KINDS: Kind[] = ['show', 'open', 'all', 'tie', ...PRIZE_ORDER]
const BUTTON = 'h-13 w-full rounded-control bg-cta text-lead font-semibold text-cta-ink'
const QUIET = 'h-12 rounded-control border border-line-strong bg-surface px-4 text-body font-semibold text-ink'

function Lab() {
  const q = new URLSearchParams(location.search)
  const asked = q.get('play') === 'wall' ? ((q.get('prize') as Kind | null) ?? 'judgment') : (q.get('play') as Kind | null)
  const [field, setField] = useState<Card[] | null>(null)
  const [real, setReal] = useState(false)
  const [playing, setPlaying] = useState<Kind | null>(() => (asked && KINDS.includes(asked) ? asked : null))
  const hold = Number(q.get('hold')) || 6500
  useEffect(() => {
    fetch('/__spine/cards.json').then((r) => (r.ok ? r.json() : Promise.reject())).then((cards: Card[]) => { setField(cards); setReal(true) }).catch(() => setField(MADE_UP))
  }, [])
  // the faces are in the browser's memory before anything plays, so no reveal waits on a download
  useEffect(() => { field?.forEach((c) => { if (c.photo) { const im = new Image(); im.src = c.photo } }) }, [field])
  const back = useCallback(() => { if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); setPlaying(null) }, [])
  const play = (k: Kind) => { void document.documentElement.requestFullscreen?.().catch(() => {}); setPlaying(k) }

  if (!field) return null
  if (playing) return <Player kind={playing} hold={hold} field={field} onBack={back} />
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center px-6 py-12">
      <Mark className="size-12" />
      <h1 className="display mt-6 text-hero">The awards reveal</h1>
      <p className="mt-3 text-lead text-ink-soft">Each button plays full screen, as the projector will show it. The winners and the figures are samples.</p>
      <button onClick={() => play('show')} data-testid="play-show" className={`${BUTTON} mt-8`}>Play the whole awards</button>
      <p className="mt-3 text-body text-ink-soft">The class on the board, then each prize in turn (the room waits about six seconds, then the reveal), then every winner together. About a minute.</p>
      <h2 className="mt-8 text-small font-semibold text-ink-muted">One part at a time</h2>
      <div className="mt-3 flex flex-wrap gap-2">
        {PRIZE_ORDER.map((k) => <button key={k} onClick={() => play(k)} data-testid={`play-${k}`} className={QUIET}>{PRIZES[k].title}</button>)}
        <button onClick={() => play('tie')} data-testid="play-tie" className={QUIET}>A tie</button>
        <button onClick={() => play('open')} data-testid="play-open" className={QUIET}>Before the first prize</button>
        <button onClick={() => play('all')} data-testid="play-all" className={QUIET}>Every winner together</button>
      </div>
      <p className="mt-6 text-small text-ink-muted">Esc comes back here. Space plays it again.{real ? '' : ' The builders’ real faces are not loaded: this run shows made-up ventures.'}</p>
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><Lab /></StrictMode>)
