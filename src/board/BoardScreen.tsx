import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { LiveDot, Mark, useNow } from '@/components/bits'
import { api, hostApi, type Board, type Card, type Guide } from '@/lib/api'
import { clock, initials, pad2, roundWord, usd } from '@/lib/format'
import { hostSession } from '@/lib/host'
import { AwardsStage } from './awards/AwardsStage'
import { session } from '@/lib/session'
import { cn } from '@/lib/utils'

// The room's board, for the projector. It shows only what the room may see: the count stays with the host
// until a prize is revealed, and the database enforces that, not this file.

/** The biggest size (in board units) at which a line of this length still fits its column. */
const fit = (text: string, max: number): CSSProperties => ({
  fontSize: `min(calc(var(--u) * ${max}), calc((100vw - var(--pad) * 2) * var(--col, 1) / ${(Math.max(text.length, 6) * 0.56).toFixed(2)}))`,
})

function BFace({ card }: { card: Pick<Card, 'photo' | 'name' | 'builder'> }) {
  const [broken, setBroken] = useState(false)
  useEffect(() => setBroken(false), [card.photo])
  return (
    <span className="b-face">
      {card.photo && !broken ? <img src={card.photo} alt="" onError={() => setBroken(true)} /> : <span aria-hidden="true">{initials(card.builder ?? card.name)}</span>}
    </span>
  )
}

export function BoardScreen() {
  const [key, setKey] = useState<string | null>(() => hostSession.key ?? session.key)
  const [b, setB] = useState<Board | null>(null)
  const [lost, setLost] = useState(false)
  const [idle, setIdle] = useState(false)
  const [full, setFull] = useState(() => !!document.fullscreenElement)
  const now = useNow(250)

  const load = useCallback(async () => {
    if (!key) return
    const r = await api.board(key)
    if (r.ok) { setB(r); setLost(false) } else if (r.code === 'no_entry') { setKey(null); setB(null) } else setLost(true)
  }, [key])
  useEffect(() => {
    if (!key) return
    void load()
    const id = setInterval(() => { if (document.visibilityState === 'visible') void load() }, 2000)
    return () => clearInterval(id)
  }, [key, load])

  // The awards put the whole class on the board, so the board asks once, when the awards begin, for everyone's
  // card: each venture's number, name, builder and face, and any classmate with no venture of their own. It asks
  // then and not earlier because a face's address is handed out to be used soon.
  const [field, setField] = useState<Card[]>([])
  const [fieldTry, setFieldTry] = useState(0)
  const awardsOn = b?.scene === 'awards'
  useEffect(() => {
    if (!key || !awardsOn || field.length) return
    let live = true
    let again = 0
    void (async () => {
      const g = await (hostSession.key === key ? hostApi.guide(key) : api.guide(key))
      if (!live) return
      if (!g.ok) { again = window.setTimeout(() => setFieldTry((n) => n + 1), 3000); return }
      const cards: Card[] = g.ventures.map((v) => ({ n: v.n, name: v.name ?? `Venture ${pad2(v.n)}`, builder: v.builder, photo: v.photo }))
      setField([...cards, ...((g as Guide & { classmates?: Card[] }).classmates ?? [])])
    })()
    return () => { live = false; clearTimeout(again) }
  }, [key, awardsOn, field.length, fieldTry])
  // the faces are in the browser's memory before the first prize is named, so no reveal waits on a download
  useEffect(() => { field.forEach((c) => { if (c.photo) { const im = new Image(); im.src = c.photo } }) }, [field])

  // keep the projector awake, and get the pointer out of the way
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null
    const wake = async () => { try { lock = await (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen') ?? null } catch { /* not granted: the board still works */ } }
    const seen = () => { if (document.visibilityState === 'visible') void wake() }
    void wake()
    document.addEventListener('visibilitychange', seen)
    let timer = setTimeout(() => setIdle(true), 3000)
    const stir = () => { setIdle(false); clearTimeout(timer); timer = setTimeout(() => setIdle(true), 3000) }
    window.addEventListener('pointermove', stir); window.addEventListener('pointerdown', stir)
    const fs = () => setFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', fs)
    return () => { void lock?.release().catch(() => {}); document.removeEventListener('visibilitychange', seen); clearTimeout(timer); window.removeEventListener('pointermove', stir); window.removeEventListener('pointerdown', stir); document.removeEventListener('fullscreenchange', fs) }
  }, [])
  const goFull = () => { void document.documentElement.requestFullscreen?.().catch(() => {}) }

  if (!key) return <div className="board"><div /><div className="b-main"><BoardGate onOpen={(k) => { session.key = k; setKey(k) }} /></div><div /></div>

  const scene = !b ? 'loading' : b.scene === 'lineup' && b.lineup.length === 0 ? 'welcome' : b.scene === 'pitch' && !b.pitch ? 'welcome' : b.scene === 'practice' && !b.practice ? 'welcome' : b.scene
  const round = b?.rounds.find((r) => r.round === b.round)
  const liveRound = scene === 'round' && !!round?.opens_at && (!round.closes_at || Date.parse(round.closes_at) > now)
  // the pill says only what the scene itself does not: which round the clock belongs to, which pitch this is
  const tag = !b ? null
    : liveRound ? `Round ${roundWord(b.round ?? 1)}`
    : scene === 'pitch' && b.pitch ? (b.pitch.order ? `Pitch ${b.pitch.order} of ${b.pitch.of}` : 'Pitching')
    : scene === 'practice' ? 'Practice' : null

  return (
    <div className={cn('board', idle && 'idle')} data-testid="board" data-scene={scene}>
      <div className="b-top">
        <span className="b-brand"><Mark /><span>Demo Day<small>Building AI Ventures</small></span></span>
        {tag && <span className="b-tag">{(liveRound || scene === 'practice') && <LiveDot />}{tag}</span>}
        {/* a room waiting for kickoff wants the time; once anything starts, this corner belongs to that scene's own clock */}
        {b && scene === 'welcome' && <span className="b-time" data-testid="board-time">{timeOfDay(now)}</span>}
      </div>

      <div className="b-main">
        {!b && <Mark className="size-16 animate-pulse" />}
        {b && scene === 'welcome' && <Welcome b={b} />}
        {b && scene === 'round' && <RoundScene b={b} now={now} />}
        {b && scene === 'lineup' && <Lineup b={b} now={now} />}
        {b && scene === 'pitch' && b.pitch && <PitchScene b={b} now={now} />}
        {b && scene === 'practice' && <PracticeScene b={b} />}
      </div>
      {/* the awards take the whole frame, under the top bar: the class's faces, then the winner */}
      {b && scene === 'awards' && <AwardsStage awards={b.awards} field={field} />}

      <div className="b-foot">{b ? foot(scene, b, now).map((line) => <span key={line}>{line} </span>) : null}</div>
      {lost && <span className="b-lost" role="status">Reconnecting</span>}
      {/* for the person at the laptop, never the room: shown while the pointer moves, gone three seconds after */}
      {!lost && <p className="b-hint" data-testid="board-hint">This board follows the host screen. Start a round there and its countdown fills this screen.</p>}
      {!full && document.fullscreenEnabled && <div className="b-tools"><button onClick={goFull}>Full screen</button></div>}
    </div>
  )
}

const timeOfDay = (ms: number) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })

/** The judges' money has opened and locked: every pitch has been heard. */
const pitchesDone = (b: Board, now: number) => { const r = b.rounds.find((x) => x.round === 3); return !!r?.opens_at && !!r.closes_at && Date.parse(r.closes_at) <= now }

function foot(scene: string, b: Board, now: number): string[] {
  if (scene === 'welcome') return ['Scan any table card to start.']
  if (scene === 'round') {
    const r = b.rounds.find((x) => x.round === b.round)
    const live = !!r?.opens_at && (!r.closes_at || Date.parse(r.closes_at) > now)
    return live ? ['Back at least three.', 'Spend your builder credits before time runs out.'] : []
  }
  if (scene === 'lineup') return pitchesDone(b, now) ? ['The judges’ bets are final.'] : b.lineup.length > 6 ? [] : ['Three minutes to pitch.', 'Three minutes of judges’ questions.']
  if (scene === 'practice') return ['Nothing here counts.']
  return []
}

function BoardGate({ onOpen }: { onOpen: (key: string) => void }) {
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  async function submit(e: FormEvent) {
    e.preventDefault()
    const k = value.trim().toLowerCase()
    if (!k || busy) return
    setBusy(true); setMsg(null)
    const r = await api.board(k)
    setBusy(false)
    if (r.ok) onOpen(k); else setMsg(r.code === 'no_entry' ? 'That is not the password. Check it and try again.' : r.message)
  }
  return (
    <form onSubmit={submit} className="b-gate" noValidate>
      <Mark className="size-12" />
      <h1 className="display mt-6 text-hero">The room’s board</h1>
      <label htmlFor="bk" className="mt-8 block text-small text-ink-muted">Password</label>
      <input id="bk" type="password" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={value} onChange={(e) => { setValue(e.target.value); setMsg(null) }}
        className="mt-2 h-13 w-full rounded-control border border-line-strong bg-surface px-4 text-lead text-ink" />
      {msg && <p role="alert" className="mt-2 text-small text-bad">{msg}</p>}
      <button type="submit" disabled={busy || !value.trim()} className="mt-3 h-13 w-full rounded-control bg-cta text-lead font-semibold text-cta-ink disabled:opacity-50">{busy ? 'Opening' : 'Open the board'}</button>
    </form>
  )
}

/** Three beats, in Kendyl's words: how many, how fast, what to do. */
function Welcome({ b }: { b: Board }) {
  return (
    <div className="b-in flex flex-col items-center" data-testid="board-welcome">
      <h1 className="b-hero">Demo Day</h1>
      <p className="b-beats"><span>{b.ventures} Ventures.</span> <span>45 Days.</span></p>
      <p className="b-charge">Fund the Builder who demonstrates the strongest AI judgment.</p>
    </div>
  )
}

function RoundScene({ b, now }: { b: Board; now: number }) {
  const r = b.rounds.find((x) => x.round === b.round)
  const name = `Round ${roundWord(b.round ?? 1)}`
  if (!r?.opens_at) {
    return <div className="b-in flex flex-col items-center"><h1 className="b-hero">{name}</h1><p className="b-lead">Starting in a moment</p></div>
  }
  const left = r.closes_at ? Date.parse(r.closes_at) - now : null
  if (left !== null && left <= 0) {
    return (
      <div className="b-in flex flex-col items-center" key="locked">
        <h1 className="b-hero" data-testid="board-locked">Locked</h1>
        <p className="b-lead wide">{name}. Every bet is final.</p>
      </div>
    )
  }
  const total = r.closes_at ? Date.parse(r.closes_at) - Date.parse(r.opens_at) : null
  return (
    <div className="flex w-full flex-col items-center">
      <p className={cn('b-clock', left !== null && left <= 60_000 && 'hot', left !== null && left <= 10_000 && 'last')} data-testid="board-clock" aria-live="off">{left === null ? 'Open' : clock(left)}</p>
      {total && left !== null && <div className="b-track"><div className="b-fill" style={{ width: `${Math.max(0, Math.min(100, (left / total) * 100))}%` }} /></div>}
      <p className="b-lead wide">{b.round === 1 ? 'Odd-numbered ventures demo. Everyone else walks and invests.' : 'Even-numbered ventures demo. Everyone else walks and invests.'}</p>
    </div>
  )
}

function Lineup({ b, now }: { b: Board; now: number }) {
  const title = pitchesDone(b, now) ? 'The pitches are done' : 'Pitching to the judges'
  return (
    <div className="b-in flex w-full flex-col items-center">
      <h1 className="b-title" style={fit('Pitching to the judges', b.lineup.length > 6 ? 4 : 5)}>{title}</h1>
      <ol className={cn('b-lineup', b.lineup.length <= 3 && 'few', b.lineup.length > 6 && 'many')} data-testid="board-lineup">
        {b.lineup.map((v, i) => (
          <li key={v.n} className="b-row">
            <span className="b-order">{i + 1}</span>
            <BFace card={v} />
            <span><b className={v.name.length > 22 ? 'long' : undefined}>{v.name}</b><span>{v.builder}</span></span>
          </li>
        ))}
      </ol>
    </div>
  )
}

function PitchScene({ b, now }: { b: Board; now: number }) {
  const p = b.pitch!
  const left = p.ends_at ? Date.parse(p.ends_at) - now : null
  const over = left !== null && left <= 0
  const what = p.phase === 'pitch' ? 'The pitch' : p.phase === 'questions' ? 'Judges’ questions' : 'Up next'
  const span = (p.minutes ?? 3) * 60_000
  // the builder's own objective, whole: the longer it is, the smaller it is set, so the room never reads a cut sentence
  // the one sentence written for guests about this venture; failing that, the builder's objective if it is short enough to read from a seat
  const o = (p.lead ?? '').trim() || ((p.objective ?? '').trim().length <= 200 ? (p.objective ?? '').trim() : '')
  // Sizes in board units. The card has about 27u of height for the name and the objective together, in a column about
  // 47u wide: the name takes what its length needs, and the objective is set at the largest size at which the whole of
  // it still fits under the name (look.mjs measures every venture's card against the frame).
  const L = p.name.length
  const nameSize = L <= 10 ? 6.8 : L <= 16 ? 5.2 : L <= 24 ? 4.4 : 3.8
  const room = 27 - (L <= 10 ? 7.1 : L <= 16 ? 5.4 : L <= 24 ? 9.2 : 11.9)
  const a = (Math.max(o.length, 40) * 0.47 * 1.28) / 47.4
  const oSize = Math.max(1.7, Math.min(3, (-1.28 + Math.sqrt(1.64 + 4 * a * room)) / (2 * a)))
  // the estimate above is then held to the real frame: if the card still stands taller than the scene, the objective steps down until it fits
  const cardRef = useRef<HTMLDivElement>(null), objRef = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    const card = cardRef.current, obj = objRef.current
    if (!card || !obj) return
    const fit = () => {
      const main = card.closest('.b-main')
      if (!main) return
      let k = 1
      obj.style.fontSize = `calc(var(--u) * ${oSize.toFixed(2)})`
      while (card.getBoundingClientRect().height > main.clientHeight && k > 0.6) { k -= 0.04; obj.style.fontSize = `calc(var(--u) * ${(oSize * k).toFixed(2)})` }
    }
    fit()
    void document.fonts?.ready.then(fit)
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [p.n, o, oSize])
  return (
    <div className="b-pitch b-in" key={p.n} data-testid="board-pitch">
      <div className="b-card" ref={cardRef}>
        <div className="b-who">
          <BFace card={p} />
          {/* the builder's name, then the venture's name, and nothing else: no venture number (her word, 2026-11-30) */}
          <p className="b-by"><b>{p.builder}</b></p>
        </div>
        <h1 className="b-title wrap" style={{ fontSize: `calc(var(--u) * ${nameSize})` }}>{p.name}</h1>
        {o && <p className="b-obj" ref={objRef} data-testid="board-pitch-objective">{o}</p>}
      </div>
      {/* the clock is for the pitcher at the front as much as for the room: the biggest thing on the scene */}
      <div className="b-timer">
        <p className="b-what">{what}</p>
        <p className={cn('b-clock', p.phase === 'up' && 'done', left !== null && left <= 30_000 && !over && 'hot', over && 'hot up')} data-testid="board-pitch-clock">{p.phase === 'up' ? '3:00' : over ? 'Time’s up' : clock(left ?? 0)}</p>
        <div className={cn('b-track', (p.phase === 'up' || left === null) && 'idle')}><div className="b-fill" style={{ width: `${p.phase === 'up' || left === null ? 100 : Math.max(0, Math.min(100, (left / span) * 100))}%` }} /></div>
        <p className="b-over">{over ? `${clock(-(left ?? 0))} over` : ''}</p>
      </div>
    </div>
  )
}

function PracticeScene({ b }: { b: Board }) {
  const bet = b.practice?.bet
  if (!bet) {
    return <div className="b-in flex flex-col items-center"><h1 className="b-hero">Watch one bet land</h1><p className="b-lead wide">Kendyl backs a venture from her phone. It shows up here.</p></div>
  }
  return (
    <div className="flex w-full flex-col items-center" key={`${bet.n}-${bet.amount}-${bet.reason}`} data-testid="board-practice">
      <p className="b-into b-in" style={fit(`${bet.who} backed ${bet.name} with`, 4.2)}>{bet.who} backed {bet.name} with</p>
      <p className="b-amount b-gold b-pop" style={fit(usd(bet.amount), 16)}>{usd(bet.amount)}</p>
      <p className="b-quote b-in">“{bet.reason}”</p>
    </div>
  )
}
