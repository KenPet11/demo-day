import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react'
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
        {/* a room waiting for kickoff wants the time; once anything starts, this corner belongs to that scene's own clock */}
        {b && scene === 'welcome' && <span className="b-time" data-testid="board-time">{timeOfDay(now)}</span>}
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
      {/* for the person at the laptop, never the room: shown while the pointer moves, gone three seconds after */}
      {!lost && <p className="b-hint" data-testid="board-hint">This board follows the host screen. Start a round there and its countdown fills this screen.</p>}
      {!full && document.fullscreenEnabled && <div className="b-tools"><button onClick={goFull}>Full screen</button></div>}
    </div>
  )
}

const timeOfDay = (ms: number) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })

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
  const what = p.phase === 'pitch' ? 'The pitch' : p.phase === 'questions' ? 'Judges’ questions' : 'Up next'
  const span = (p.minutes ?? 3) * 60_000
  // the builder's own objective, whole: the longer it is, the smaller it is set, so the room never reads a cut sentence
  const o = (p.objective ?? '').trim()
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
          <p className="b-by"><b>{p.builder}</b>{p.n ? <span>Venture {pad2(p.n)}</span> : null}</p>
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

const NBSP = '\u00a0'   // holds a row open where a prize has no second line

/** How a winner reads for each prize: who is big, what sits under them. */
function winnerLines(prize: PrizeKey, w: Winner): { main: string; sub: string | null } {
  if (prize === 'spark') return { main: w.builder ?? w.name, sub: w.builder ? `Builder of ${w.name}` : null }
  return { main: w.name, sub: w.builder ? `Built by ${w.builder}` : null }
}

/** solo: one winner, the face beside the name, at one size whatever the name (a long name takes two lines).
 *  tie: two or more, side by side. */
function WinnerCard({ prize, w, detail, mode }: { prize: PrizeKey; w: Winner; detail?: string; mode: 'solo' | 'tie' }) {
  const { main, sub } = winnerLines(prize, w)
  const size: CSSProperties = { fontSize: `calc(var(--u) * ${mode === 'tie' ? 4.6 : main.length > 30 ? 4.6 : 7.4})` }
  return (
    <div className={cn('b-winner', mode === 'solo' && 'solo')}>
      <span className="b-pop"><BFace card={w} /></span>
      <div>
        {mode === 'solo' && <p className="b-kicker b-in">{PRIZES[prize].title}</p>}
        <h2 className="b-title wrap b-gold b-pop late" style={size} data-testid="board-winner">{main}</h2>
        {sub && <p className="b-sub b-in">{sub}</p>}
        {prize === 'judgment' && w.total !== undefined && (
          <>
            <p className="b-sum b-in">{usd(w.total)}</p>
            <p className="b-split b-in">{usdShort(w.room ?? 0)} from the room, {usdShort(w.judges ?? 0)} from the judges</p>
          </>
        )}
        {prize !== 'judgment' && detail && <p className="b-chip b-in">{detail}</p>}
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
    // every name at one size: a big single line when all are short, a smaller size that wraps when one is long
    const size: CSSProperties = longest.length > 16 ? { fontSize: 'calc(var(--u) * 2.6)' } : fit(longest, 4.2)
    return (
      <div className="b-all b-in" data-testid="board-all" style={{ '--cols': Math.max(out.length, 1), '--rows': figures ? 5 : 4 } as CSSProperties}>
        {out.map((p) => {
          const lines = p.winners!.map((w) => winnerLines(p.key, w))
          const figure = p.key === 'judgment' ? (p.winners![0].total !== undefined ? usd(p.winners![0].total) : '') : p.detail ?? ''
          return (
            <div key={p.key} className="b-allcol">
              <h3>{PRIZES[p.key].title}</h3>
              <span className="b-allfaces">{p.winners!.map((w, k) => <BFace key={k} card={w} />)}</span>
              <h2 className="b-title wrap b-gold" style={size} data-testid="board-winner">{lines.map((x) => x.main).join(' and ')}</h2>
              <p className="b-sub">{lines.length === 1 && lines[0].sub ? lines[0].sub : NBSP}</p>
              {figures && <p className="b-chip">{figure}</p>}
            </div>
          )
        })}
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
