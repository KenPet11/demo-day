import { useCallback, useEffect, useState, type CSSProperties, type FormEvent } from 'react'
import { LiveDot, Mark, useNow } from '@/components/bits'
import { api, type Board, type Card, type Prize, type PrizeKey, type Winner } from '@/lib/api'
import { clock, initials, pad2, roundWord, usd, usdShort } from '@/lib/format'
import { hostSession } from '@/lib/host'
import { PRIZE_ORDER, PRIZES } from '@/lib/prizes'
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
  const award = b && scene === 'awards' ? b.awards.current : null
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
        <span className="b-brand"><Mark /><span>Demo Day <small>· Building AI Ventures</small></span></span>
        {tag && <span className="b-tag">{(liveRound || scene === 'practice') && <LiveDot />}{tag}</span>}
      </div>

      <div className="b-main">
        {!b && <Mark className="size-16 animate-pulse" />}
        {b && scene === 'welcome' && <Welcome b={b} />}
        {b && scene === 'round' && <RoundScene b={b} now={now} />}
        {b && scene === 'lineup' && <Lineup b={b} />}
        {b && scene === 'pitch' && b.pitch && <PitchScene b={b} now={now} />}
        {b && scene === 'practice' && <PracticeScene b={b} />}
        {b && scene === 'awards' && <AwardsScene b={b} current={award ?? null} />}
      </div>

      <div className="b-foot">{b ? foot(scene, b, now).map((line) => <span key={line}>{line} </span>) : null}</div>
      {lost && <span className="b-lost" role="status">Reconnecting</span>}
      {!full && document.fullscreenEnabled && <div className="b-tools"><button onClick={goFull}>Full screen</button></div>}
    </div>
  )
}

function foot(scene: string, b: Board, now: number): string[] {
  if (scene === 'welcome') return ['Scan any table card to start.']
  if (scene === 'round') {
    const r = b.rounds.find((x) => x.round === b.round)
    const live = !!r?.opens_at && (!r.closes_at || Date.parse(r.closes_at) > now)
    return live ? ['Back at least three, and say why.', 'Investing locks at zero.'] : []
  }
  if (scene === 'lineup') return b.lineup.length > 6 ? [] : ['Three minutes to pitch.', 'Three minutes of judges’ questions.']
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

function Welcome({ b }: { b: Board }) {
  return (
    <div className="b-in flex flex-col items-center">
      <h1 className="b-hero">Demo Day</h1>
      <p className="b-lead">{b.ventures} ventures, built in about 45 days. Back the judgment you would fund.</p>
    </div>
  )
}

function RoundScene({ b, now }: { b: Board; now: number }) {
  const r = b.rounds.find((x) => x.round === b.round)
  const name = `Round ${roundWord(b.round ?? 1)}`
  if (!r?.opens_at) {
    return <div className="b-in flex flex-col items-center"><h1 className="b-hero">{name}</h1><p className="b-lead">Starting in a moment.</p></div>
  }
  const left = r.closes_at ? Date.parse(r.closes_at) - now : null
  if (left !== null && left <= 0) {
    return (
      <div className="b-in flex flex-col items-center" key="locked">
        <h1 className="b-hero" data-testid="board-locked">Locked</h1>
        <p className="b-lead wide">{name} is locked. Every bet is final.</p>
      </div>
    )
  }
  const total = r.closes_at ? Date.parse(r.closes_at) - Date.parse(r.opens_at) : null
  return (
    <div className="flex w-full flex-col items-center">
      <p className={cn('b-clock', left !== null && left <= 60_000 && 'hot', left !== null && left <= 10_000 && 'last')} data-testid="board-clock" aria-live="off">{left === null ? 'Open' : clock(left)}</p>
      {total && left !== null && <div className="b-track"><div className="b-fill" style={{ width: `${Math.max(0, Math.min(100, (left / total) * 100))}%` }} /></div>}
      <p className="b-lead wide">{b.round === 1 ? 'Odd tables demo. Everyone else walks and invests.' : 'Even tables demo. Everyone else walks and invests.'}</p>
    </div>
  )
}

function Lineup({ b }: { b: Board }) {
  return (
    <div className="b-in flex w-full flex-col items-center">
      <h1 className="b-title" style={fit('Pitching to the judges', b.lineup.length > 6 ? 4 : 5)}>Pitching to the judges</h1>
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
  const what = p.phase === 'pitch' ? 'The pitch' : p.phase === 'questions' ? 'Judges’ questions' : 'Up next: the pitch'
  return (
    <div className="b-pitch b-in" key={p.n} data-testid="board-pitch">
      <div>
        <BFace card={p} />
        <h1 className="b-title wrap" style={{ fontSize: `calc(var(--u) * ${p.name.length > 30 ? 4.6 : p.name.length > 18 ? 5.8 : 7.2})`, marginTop: 'calc(var(--u) * 2.4)' }}>{p.name}</h1>
        <p className="b-by">Built by <b>{p.builder}</b></p>
        {p.n ? <p className="b-table">Table {pad2(p.n)}</p> : null}
      </div>
      <div className="b-timer">
        <p className="b-what">{what}</p>
        <p className={cn('b-clock', p.phase === 'up' && 'done', left !== null && left <= 30_000 && !over && 'hot', over && 'hot up')} data-testid="board-pitch-clock">{p.phase === 'up' ? '3:00' : over ? 'Time’s up' : clock(left ?? 0)}</p>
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

/** How a winner reads for each prize: who is big, what sits under them. */
function winnerLines(prize: PrizeKey, w: Winner): { main: string; sub: string | null } {
  if (prize === 'spark') return { main: w.builder ?? w.name, sub: w.builder ? `Builder of ${w.name}` : null }
  return { main: w.name, sub: w.builder ? `Built by ${w.builder}` : null }
}

/** solo: one winner, the face beside the name, at one size whatever the name (a long name takes two lines).
 *  tie: two or more, side by side. all: every prize on one board, every name at the size the longest needs. */
function WinnerCard({ prize, w, detail, mode, sizeBy, figures = true }: { prize: PrizeKey; w: Winner; detail?: string; mode: 'solo' | 'tie' | 'all'; sizeBy?: string; figures?: boolean }) {
  const { main, sub } = winnerLines(prize, w)
  // all: every name at one size. Short names share a big line; with a long one among them, a smaller size and as
  // many lines as the longest needs, held open under every name so the rows below stay level.
  const longest = sizeBy ?? main
  const long = mode === 'all' && longest.length > 16
  const lines = long ? Math.min(3, Math.ceil((longest.length * 0.56 * 2.6) / 26)) : 1
  const size: CSSProperties = mode === 'all' ? (long ? { fontSize: 'calc(var(--u) * 2.6)', minHeight: `${(lines * 1.04).toFixed(2)}em` } : fit(longest, 4.2))
    : { fontSize: `calc(var(--u) * ${mode === 'tie' ? 4.6 : main.length > 30 ? 4.6 : 7.4})` }
  return (
    <div className={cn('b-winner', mode === 'solo' && 'solo')}>
      <span className="b-pop"><BFace card={w} /></span>
      <div>
        {mode === 'solo' && <p className="b-kicker b-in">{PRIZES[prize].title}</p>}
        <h2 className={cn('b-title b-gold b-pop late', (mode !== 'all' || long) && 'wrap')} style={size} data-testid="board-winner">{main}</h2>
        {(sub || mode === 'all') && <p className="b-sub b-in">{sub ?? ' '}</p>}
        {prize === 'judgment' && w.total !== undefined && mode !== 'all' && (
          <>
            <p className="b-sum b-in">{usd(w.total)}</p>
            <p className="b-split b-in">{usdShort(w.room ?? 0)} from the room, {usdShort(w.judges ?? 0)} from the judges</p>
          </>
        )}
        {prize === 'judgment' && w.total !== undefined && mode === 'all' && figures && <p className="b-chip b-in">{usd(w.total)}</p>}
        {prize !== 'judgment' && detail && figures && <p className="b-chip b-in">{detail}</p>}
      </div>
    </div>
  )
}

function AwardsScene({ b, current }: { b: Board; current: PrizeKey | 'all' | null }) {
  const byKey = (k: PrizeKey) => b.awards.prizes.find((p) => p.key === k) as Prize
  if (current === 'all') {
    const out = PRIZE_ORDER.map(byKey).filter((p) => p.status === 'revealed' && (p.winners?.length ?? 0) > 0)
    const longest = out.flatMap((p) => p.winners!.map((w) => winnerLines(p.key, w).main)).reduce((a, s) => (s.length > a.length ? s : a), '')
    // a figure under every winner or under none: one prize with no number would leave a hole in the row
    const figures = out.every((p) => p.key === 'judgment' || !!p.detail)
    return (
      <div className="b-all b-in" data-testid="board-all" style={{ gridTemplateColumns: out.length < 3 ? `repeat(${Math.max(out.length, 1)}, minmax(0, 1fr))` : undefined }}>
        {out.map((p) => (
          <div key={p.key}>
            <h3>{PRIZES[p.key].title}</h3>
            {p.winners!.map((w, i) => <WinnerCard key={i} prize={p.key} w={w} detail={p.detail} mode="all" sizeBy={longest} figures={figures} />)}
          </div>
        ))}
      </div>
    )
  }
  if (!current) {
    return (
      <div className="b-in flex flex-col items-center">
        <h1 className="b-hero">The awards</h1>
        <div className="b-prizes">{PRIZE_ORDER.map((k) => <span key={k}>{PRIZES[k].title}</span>)}</div>
      </div>
    )
  }
  const p = byKey(current)
  if (p.status !== 'revealed' || !p.winners?.length) {
    return (
      <div className="b-in flex flex-col items-center" key={`${current}-named`} data-testid="board-prize">
        <h1 className="b-title" style={fit(PRIZES[current].title, 9.6)}>{PRIZES[current].title}</h1>
        <p className="b-lead wide">{PRIZES[current].line}</p>
      </div>
    )
  }
  const many = p.winners.length
  return (
    <div className="flex w-full flex-col items-center" key={`${current}-out`} data-testid="board-reveal">
      <p className={cn('b-kicker b-in', many === 1 && 'b-ktop-solo')}>{PRIZES[current].title}</p>
      <div className="b-winners">
        {p.winners.map((w, i) => <WinnerCard key={i} prize={current} w={w} detail={p.detail} mode={many > 1 ? 'tie' : 'solo'} />)}
      </div>
    </div>
  )
}
