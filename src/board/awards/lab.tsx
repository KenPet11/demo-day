import { StrictMode, useCallback, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Mark } from '@/components/bits'
import type { Awards, Card, Prize, PrizeKey, Winner } from '@/lib/api'
import { PRIZE_ORDER } from '@/lib/prizes'
import { AwardsStage, type AwardsConcept } from './AwardsStage'
import '@/index.css'

// The awards lab: one plain page that plays the board's awards scenes on sample winners, so they can be judged
// without the live app. It feeds AwardsStage exactly what the board gets from the host's taps. Not part of the
// built app (index.html never loads it). Run it with vite.lab.config.ts.

const CONCEPTS: { id: AwardsConcept; letter: string; line: string }[] = [
  { id: 'wall', letter: 'A', line: 'The whole class is on the board. The lights go out until one face is left, and it takes the screen.' },
  { id: 'reel', letter: 'B', line: 'One great ring. Every face runs through it, it goes dark, and the winner lands in it.' },
]

// which venture number wins each prize in the sample, and what its figure says
const SAMPLE: Record<PrizeKey, { n: number; detail?: string; total?: number; room?: number; judges?: number }> = {
  cx: { n: 5, detail: '14 votes' },
  spark: { n: 12, detail: '1,240 Spark points' },
  judgment: { n: 9, total: 6_450_000, room: 1_450_000, judges: 5_000_000 },
}

// with no folder of real ventures to read: invented ones, initials for faces
const MADE_UP: Card[] = Array.from({ length: 31 }, (_, i) => ({ n: i + 1, name: `Venture ${String.fromCharCode(65 + (i % 26))}${i > 25 ? i - 25 : ''}`, builder: `Builder ${i + 1}`, photo: null }))

function winnerOf(field: Card[], prize: PrizeKey): { winners: Winner[]; detail?: string } {
  const s = SAMPLE[prize]
  const card = field.find((c) => c.n === s.n) ?? field[0]
  return { winners: [{ ...card, ...(s.total ? { total: s.total, room: s.room, judges: s.judges } : {}) }], detail: s.detail }
}

/** What the board would hold after the host's taps: 'named' is the first tap on a prize, 'revealed' the second. */
function awardsAt(field: Card[], prize: PrizeKey, status: 'named' | 'revealed'): Awards {
  const prizes: Prize[] = PRIZE_ORDER.map((key) => (key === prize ? (status === 'revealed' ? { key, status, ...winnerOf(field, key) } : { key, status }) : { key, status: 'hidden' }))
  return { current: prize, prizes }
}

function Player({ concept, prize, hold, field, onBack }: { concept: AwardsConcept; prize: PrizeKey; hold: number; field: Card[]; onBack: () => void }) {
  const [run, setRun] = useState(0)
  const [status, setStatus] = useState<'named' | 'revealed'>('named')
  const [idle, setIdle] = useState(true)
  useEffect(() => {
    setStatus('named')
    const id = window.setTimeout(() => setStatus('revealed'), hold)
    return () => clearTimeout(id)
  }, [run, hold])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onBack()
      else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); setStatus((s) => { if (s === 'named') return 'revealed'; setRun((r) => r + 1); return 'named' }) }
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
      <div className="b-top"><span className="b-brand"><Mark /><span>Demo Day <small>· Building AI Ventures</small></span></span></div>
      <div className="b-main" />
      <div className="b-foot" />
      <AwardsStage key={run} awards={awardsAt(field, prize, status)} field={field} concept={concept} />
      <div className="b-tools" style={{ pointerEvents: idle ? 'none' : 'auto' }}>
        <button onClick={() => setRun((r) => r + 1)}>Play again</button>
        <button onClick={onBack}>Back</button>
      </div>
    </div>
  )
}

function Lab() {
  const q = new URLSearchParams(location.search)
  const [field, setField] = useState<Card[] | null>(null)
  const [real, setReal] = useState(false)
  const [playing, setPlaying] = useState<AwardsConcept | null>(() => (q.get('play') === 'wall' || q.get('play') === 'reel' ? (q.get('play') as AwardsConcept) : null))
  const prize = (PRIZE_ORDER.includes(q.get('prize') as PrizeKey) ? q.get('prize') : 'judgment') as PrizeKey
  const hold = Number(q.get('hold')) || 6500
  useEffect(() => {
    fetch('/__spine/cards.json').then((r) => (r.ok ? r.json() : Promise.reject())).then((cards: Card[]) => { setField(cards); setReal(true) }).catch(() => setField(MADE_UP))
  }, [])
  // the faces are in the browser's memory before anything plays, so no reveal waits on a download
  useEffect(() => { field?.forEach((c) => { if (c.photo) { const im = new Image(); im.src = c.photo } }) }, [field])
  const back = useCallback(() => { if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); setPlaying(null) }, [])
  const play = (id: AwardsConcept) => { void document.documentElement.requestFullscreen?.().catch(() => {}); setPlaying(id) }

  if (!field) return null
  if (playing) return <Player concept={playing} prize={prize} hold={hold} field={field} onBack={back} />
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center px-6 py-12">
      <Mark className="size-12" />
      <h1 className="display mt-6 text-hero">The awards reveal</h1>
      <p className="mt-3 text-lead text-ink-soft">Two ways to stage the top prize. Each plays full screen, as the projector will show it: about six seconds of the room waiting, then the reveal. The winner and the figure are samples.</p>
      <div className="mt-8 grid gap-4">
        {CONCEPTS.map((c) => (
          <section key={c.id} className="rounded-card border border-line bg-surface p-5">
            <button onClick={() => play(c.id)} data-testid={`play-${c.id}`} className="h-13 w-full rounded-control bg-cta text-lead font-semibold text-cta-ink">Play concept {c.letter}</button>
            <p className="mt-3 text-body text-ink-soft">{c.line}</p>
          </section>
        ))}
      </div>
      <p className="mt-6 text-small text-ink-muted">Esc comes back here. Space plays it again.{real ? '' : ' The builders’ real faces are not loaded: this run shows made-up ventures.'}</p>
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><Lab /></StrictMode>)
