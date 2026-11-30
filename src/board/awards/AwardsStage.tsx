import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { Awards, Card, Prize, PrizeKey, Winner } from '@/lib/api'
import { initials, usd } from '@/lib/format'
import { PRIZE_ORDER, PRIZES } from '@/lib/prizes'
import { cn } from '@/lib/utils'
import './awards.css'

// THE AWARDS, on the room's board. The winner is the show: a builder's face and a venture's name fill the screen,
// and the prize is a small tab. The whole class is on the board while the room waits; at the reveal the lights go
// out until one face is left, and it takes the screen.
//
// The board learns who won only at the host's second tap, so nothing here can leak: while a prize is held back this
// file has every face and no winner at all. The lights go out in an order drawn at random, never by rank, and the
// last wave takes everyone left at once, so the room never sees a runner-up.
//
// What it is given:
//   awards  what the board already receives: which prize is up (or 'all', or none) and each prize's status and winners
//   field   everyone whose face belongs on the wall: one card per venture (n, name, builder, photo) and one per
//           classmate with no venture (name, photo)

/** A length in board units: one hundredth of the frame's width when it is wide, of its height when it is upright. */
const U = (n: number) => `calc(var(--u) * ${Number(n.toFixed(3))})`

/** The frame, in board units. Wide is the projector (100 by 56.25); tall is a phone held upright (56.25 by 100). */
type Shape = { tall: boolean; W: number; H: number; wallW: number; wallH: number; wallY: number; px: number; py: number; pd: number; col: number }
const WIDE: Shape = { tall: false, W: 100, H: 56.25, wallW: 91, wallH: 37.2, wallY: 29.8, px: 25, py: 31, pd: 34, col: 48 }
const TALL: Shape = { tall: true, W: 56.25, H: 100, wallW: 51, wallH: 70, wallY: 50, px: 28.125, py: 30, pd: 33, col: 48 }

function useTall(): boolean {
  const [tall, setTall] = useState(() => window.matchMedia('(orientation: portrait)').matches)
  useEffect(() => {
    const m = window.matchMedia('(orientation: portrait)')
    const on = () => setTall(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return tall
}

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

function shuffled<T>(list: T[]): T[] {
  const a = list.slice()
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a
}

const same = (c: Card, w: Winner) => (w.n != null && c.n != null ? c.n === w.n : w.n == null && c.n == null && c.name === w.name)
const idOf = (c: Card) => (c.n != null ? `#${c.n}` : c.name)

/** How a winner reads, the same on every prize: the builder's name large, the venture's name under it, and nothing
 *  else (no "Built by", no "Builder of"; her word, 2026-11-30). A classmate with no venture is one name. */
function winnerLines(w: Winner): { main: string; sub: string | null } {
  return { main: w.builder ?? w.name, sub: w.builder ? w.name : null }
}

function Face({ card }: { card: Pick<Card, 'photo' | 'name' | 'builder'> }) {
  const [broken, setBroken] = useState(false)
  useEffect(() => setBroken(false), [card.photo])
  return card.photo && !broken
    ? <img src={card.photo} alt="" draggable={false} onError={() => setBroken(true)} />
    : <b aria-hidden="true">{initials(card.builder ?? card.name)}</b>
}

/** Walks through a list of moments (milliseconds after `on` turns true) and says which one the scene has reached. */
function useSteps(on: boolean, marks: readonly number[], key: string | null): number {
  const [step, setStep] = useState(0)
  useEffect(() => {
    setStep(0)
    if (!on) return
    const ids = marks.map((ms, i) => window.setTimeout(() => setStep((s) => Math.max(s, i + 1)), ms))
    return () => ids.forEach((id) => clearTimeout(id))
    // the marks are fixed for one reveal: they are chosen when it starts
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, key])
  return step
}

/** Counts from zero to the target once, easing out, so the last digits land slowly. */
function useCountUp(target: number, ms: number, on: boolean) {
  const [v, setV] = useState(0)
  useEffect(() => {
    if (!on) { setV(0); return }
    if (still()) { setV(target); return }
    let raf = 0
    const t0 = performance.now()
    const grain = target >= 100_000 ? 1000 : 1
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / ms)
      setV(k < 1 ? Math.round((target * (1 - Math.pow(1 - k, 4))) / grain) * grain : target)
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target, ms, on])
  return v
}

// ------------------------------------------------------------------------------------------ the winner's name
/** A name broken into `n` lines at its spaces, the way that keeps its longest line shortest. */
function breakInto(words: string[], n: number): string[] {
  if (n <= 1 || words.length <= 1) return [words.join(' ')]
  let best: string[] = [words.join(' ')]
  let bestLen = Infinity
  const cut = (from: number, left: number, acc: string[]) => {
    if (left === 1) {
      const lines = [...acc, words.slice(from).join(' ')]
      const longest = Math.max(...lines.map((l) => l.length))
      if (longest < bestLen) { bestLen = longest; best = lines }
      return
    }
    for (let i = from + 1; i <= words.length - (left - 1); i++) cut(i, left - 1, [...acc, words.slice(from, i).join(' ')])
  }
  cut(0, Math.min(n, words.length), [])
  return best
}

/** The name as big as its column allows: one line when it is short, two or three when it is long. `caps` is the
 *  tallest each count of lines may stand. Sizes in board units. */
function fitName(name: string, col: number, caps: readonly number[]): { lines: string[]; size: number } {
  const words = name.trim().split(/\s+/)
  let pick = { lines: [name], size: 0 }
  for (let n = 1; n <= caps.length; n++) {
    const lines = breakInto(words, n)
    if (lines.length < n) break
    const longest = Math.max(...lines.map((l) => l.length), 2)
    const size = Math.min(caps[n - 1], col / (longest * 0.6))
    if (size > pick.size + 0.2) pick = { lines, size }
  }
  return pick
}

/** `rows`: hold the name open to this many lines, so names of different lengths side by side keep what is under them level. */
function Name({ text, col, caps, rows }: { text: string; col: number; caps: readonly number[]; rows?: number }) {
  const { lines, size } = useMemo(() => fitName(text, col, caps), [text, col, caps])
  return (
    <h1 className="aw-name" style={{ fontSize: U(size), minHeight: rows ? `${(rows * 1.04).toFixed(2)}em` : undefined }} data-testid="board-winner">
      {lines.map((l, i) => <span key={i} className="aw-line"><span style={{ animationDelay: `${i * 90}ms` }}>{l}</span></span>)}
    </h1>
  )
}

function parseDetail(detail?: string): { n: number; unit: string } | null {
  const m = /^\s*([\d,]+)\s*(.*)$/.exec(detail ?? '')
  if (!m) return null
  const n = Number(m[1].replace(/,/g, ''))
  return Number.isFinite(n) && n > 0 ? { n, unit: m[2] } : null
}

/** What a prize's figure says: the money the top prize's winner raised, or the count the host typed for the other two. */
function figureOf(prize: PrizeKey, w: Winner, detail?: string): { n: number | null; money: boolean; unit: string } | null {
  // the top prize is the dollar amount alone: the awards never say "builder credits" (her word, 2026-11-30)
  if (prize === 'judgment') return w.total !== undefined ? { n: w.total, money: true, unit: '' } : null
  const counted = parseDetail(detail)
  if (counted) return { n: counted.n, money: false, unit: counted.unit }
  return detail?.trim() ? { n: null, money: false, unit: detail.trim() } : null
}

/** The one figure the room ever sees: the winner's own, and only once they are named. */
function Figure({ prize, w, detail, on, each }: { prize: PrizeKey; w: Winner; detail?: string; on: boolean; each?: boolean }) {
  const f = figureOf(prize, w, detail)
  const v = useCountUp(f?.n ?? 0, 1500, on)
  if (!f) return null
  return (
    <div className={cn('aw-figure', on && 'in')} data-testid="board-figure">
      {f.n !== null && <p className="aw-fig">{f.money ? usd(v) : v.toLocaleString('en-US')}</p>}
      {(f.unit || (each && f.money)) && <p className={cn('aw-unit', f.n === null && 'lone')}>{f.money ? 'each' : f.unit}</p>}
    </div>
  )
}

/** The course's mark as a frame: the ring, the ember on top, and a builder's face where the peak would be.
 *  x, y: its centre; d: the face's width. `from` is the place on the wall it grows out of. */
function Portrait({ card, x, y, d, from, className, late }: { card: Card; x: number; y: number; d: number; from?: { x: number; y: number; d: number } | null; className?: string; late?: number }) {
  const vars: Record<string, string | number> = { '--x': x, '--y': y, '--d': d }
  if (from !== undefined) Object.assign(vars, { '--fx': ((from?.x ?? x) - x).toFixed(2), '--fy': ((from?.y ?? y) - y).toFixed(2), '--fs': from ? (from.d / d).toFixed(3) : '0.3' })
  if (late) vars.animationDelay = `${late}ms`
  return (
    <div className={cn('aw-portrait', from !== undefined && 'fly', className)} style={vars as CSSProperties}>
      <span className="aw-ring" />
      <span className="aw-disc"><Face card={card} /></span>
      <span className="aw-ember" />
    </div>
  )
}

/** The cut to the winner: one bar of light across the frame, and one flash behind the face as it arrives. Once. */
function Cut({ x, y }: { x: number; y: number }) {
  return (
    <span className="aw-cut" aria-hidden="true" style={{ '--cx': x, '--cy': y } as CSSProperties}>
      <i className="aw-flash" />
      <i className="aw-wipe" />
    </span>
  )
}

// ------------------------------------------------------------------------------------------------ the wall
type Spot = { x: number; y: number; d: number; delay: number }

/** Where each face sits on the wall: rows nested like a honeycomb, sized to fill the frame under the top bar. */
function wallSpots(n: number, s: Shape): Spot[] {
  const per = s.tall ? (n <= 12 ? 3 : n <= 24 ? 4 : 5) : Math.ceil(n / (n <= 10 ? 2 : n <= 21 ? 3 : 4))
  const rows = Math.max(1, Math.ceil(n / per))
  const pitch = Math.min(13, s.wallW / (per + 0.5), s.wallH / (0.87 + (rows - 1) * 0.88))
  const d = pitch * 0.87, dy = pitch * 0.88
  const left = s.W / 2 - ((per - 0.5) * pitch) / 2
  return Array.from({ length: n }, (_, i) => {
    const r = Math.floor(i / per), k = i % per
    const count = r === rows - 1 ? n - per * (rows - 1) : per
    // a short last row nests under the row above it
    const start = count === per ? left + (r % 2 ? pitch / 2 : 0) : left + (r > 0 && (r - 1) % 2 ? pitch / 2 : 0) + ((per - count) / 2) * pitch
    const x = start + k * pitch, y = s.wallY + (r - (rows - 1) / 2) * dy
    return { x, y, d, delay: Math.round(Math.hypot(x - s.W / 2, (y - s.wallY) * 1.5) * 11) }
  })
}

// ------------------------------------------------------------------------------------------------ one winner
/** One winner: the face fills one side of the frame, the name the other, as big as it goes. */
function Solo({ prize, w, detail, s, from, step }: { prize: PrizeKey; w: Winner; detail?: string; s: Shape; from: Spot | null; step: number }) {
  const { main, sub } = winnerLines(w)
  return (
    <div className="aw-hero" data-testid="board-reveal">
      <Cut x={s.px} y={s.py} />
      <Portrait card={w} x={s.px} y={s.py} d={s.pd} from={from} />
      <div className={cn('aw-words', step >= 7 && 'in')}>
        <p className="aw-tab">{PRIZES[prize].title}</p>
        <Name text={main} col={s.col} caps={SOLO_CAPS} />
        <span className="aw-rule" />
        {sub && <p className="aw-by" style={sub.length > 30 ? { fontSize: U(2.9) } : undefined}>{sub}</p>}
        <Figure prize={prize} w={w} detail={detail} on={step >= 8} />
      </div>
    </div>
  )
}
const SOLO_CAPS = [15, 8.8, 5.9] as const
const TIE_CAPS = [5.2, 3.6, 2.6] as const
const ALL_CAPS = [4.8, 3.5, 2.7] as const
const linesAt = (text: string, col: number, size: number) => fitName(text, col, [size, size, size]).lines

/** A tie: the winners side by side, each face over its own name, and the figure they share under them. */
function Tie({ prize, winners, detail, s, from, step }: { prize: PrizeKey; winners: Winner[]; detail?: string; s: Shape; from: (Spot | null)[]; step: number }) {
  const k = winners.length
  const d = Math.min(21, s.W / k - 7)
  // clear of the prize's tab, which stays up over a tie
  const y = s.tall ? 31 : 12.3 + d / 2
  const colW = s.W / k - 5
  // every name at one size, the size the longest of them needs, and every name block as tall as the tallest
  const mains = winners.map((w) => winnerLines(w).main)
  const size = Math.min(...mains.map((t) => fitName(t, colW, TIE_CAPS).size))
  const caps = useMemo(() => [size, size, size] as const, [size])
  const rows = Math.max(...mains.map((t) => linesAt(t, colW, size).length))
  return (
    <div className="aw-hero tie" data-testid="board-reveal">
      <Cut x={s.W / 2} y={y} />
      {winners.map((w, i) => {
        const x = (s.W * (i + 0.5)) / k
        const { main, sub } = winnerLines(w)
        return (
          <div key={i}>
            <Portrait card={w} x={x} y={y} d={d} from={from[i]} />
            <div className={cn('aw-under', step >= 7 && 'in')} style={{ left: U(x - colW / 2), width: U(colW), top: U(y + d / 2 + 2.6) }}>
              <Name text={main} col={colW} caps={caps} rows={rows} />
              {sub && <p className="aw-by">{sub}</p>}
            </div>
          </div>
        )
      })}
      <div className="aw-shared"><Figure prize={prize} w={winners[0]} detail={detail} on={step >= 8} each /></div>
    </div>
  )
}

// ------------------------------------------------------------------------------------------------ every winner
/** Every winner on one board, for the photo. A prize to a column, the winner first: the face, the name, who built it,
 *  and only then which prize and its figure. */
function All({ prizes, s }: { prizes: Prize[]; s: Shape }) {
  const out = prizes.filter((p) => p.status === 'revealed' && (p.winners?.length ?? 0) > 0)
  const n = Math.max(out.length, 1)
  const colW = s.tall ? 30 : 27
  const names = out.map((p) => p.winners!.map((w) => winnerLines(w).main).join(' and '))
  // every name at one size, the size the longest of them needs, and every name block as tall as the tallest
  const size = Math.min(...names.map((t) => fitName(t, colW, ALL_CAPS).size), ALL_CAPS[0])
  const rows = Math.max(...names.map((t) => linesAt(t, colW, size).length), 1)
  // the venture's name under the builder's: one size for every column, small enough that the longest takes two lines at most
  const subs = out.map((p) => (p.winners!.length === 1 ? winnerLines(p.winners![0]).sub : null))
  const longest = Math.max(0, ...subs.map((t) => t?.length ?? 0))
  const subSize = Math.max(2.1, Math.min(2.7, (colW * 2) / (Math.max(longest, 1) * 0.55)))
  const subRows = longest * subSize * 0.5 > colW ? 2 : 1
  return (
    <div className="aw-all" data-testid="board-all">
      {out.map((p, i) => {
        const ws = p.winners!
        const d = (s.tall ? 17 : 19) / Math.sqrt(ws.length)
        const cx = s.tall ? 12.5 : s.W / 2 + (i - (n - 1) / 2) * 32
        // level with the header's margin on the left, and lower when the names are short so the block sits mid-frame
        const cy = s.tall ? 14 + ((s.H - 14) * (i + 0.5)) / n : 19.6 + (3 - rows) * 1.3 - (subRows - 1) * 0.9
        const late = i * 260
        const f = figureOf(p.key, ws[0], p.detail)
        const words: CSSProperties = s.tall
          ? { left: U(24), width: U(colW), top: U(cy - 9.5), animationDelay: `${late + 150}ms` }
          : { left: U(cx - colW / 2), width: U(colW), top: U(cy + 12.3), animationDelay: `${late + 150}ms` }
        return (
          <div key={p.key} className="aw-col">
            {ws.map((w, k) => <Portrait key={k} card={w} x={cx + (k - (ws.length - 1) / 2) * d * 0.8} y={cy} d={d} className="pop" late={late} />)}
            <div className="aw-colwords" style={words}>
              <h2 className="aw-allname" style={{ fontSize: U(size), minHeight: s.tall ? undefined : `${(rows * 1.04).toFixed(2)}em` }} data-testid="board-winner">{linesAt(names[i], colW, size).map((l, k) => <span key={k}>{l}</span>)}</h2>
              <p className="aw-by" style={{ fontSize: U(subSize), minHeight: s.tall ? undefined : `${(subRows * 1.15).toFixed(2)}em` }}>{subs[i] ?? '\u00a0'}</p>
              <p className="aw-coltab"><span className="aw-tab quiet">{PRIZES[p.key].title}</span></p>
              {f && <p className="aw-allfig">{f.n === null ? f.unit : f.money ? usd(f.n) : `${f.n.toLocaleString('en-US')} ${f.unit}`}</p>}
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ------------------------------------------------------------------------------------------------ the stage
// A reveal, in milliseconds after the host's second tap. 1 to 4: the lights go out in four waves. 5: only the winner
// is lit. 6: the face takes the screen. 7: the name. 8: the figure.
const REVEAL = [80, 640, 1140, 1580, 2800, 4300, 5150, 5700] as const
// A board that did not watch the prize being held back (opened late, or the host tapped Show again): straight to the winner.
const ARRIVE = [0, 0, 0, 0, 0, 40, 520, 1050] as const
const NOBODY: Winner[] = []

export function AwardsStage({ awards, field }: { awards: Awards; field: Card[] }) {
  const tall = useTall()
  const s = tall ? TALL : WIDE
  const cur = awards.current
  const prize = cur && cur !== 'all' ? awards.prizes.find((x) => x.key === cur) ?? null : null
  const revealed = !!prize && prize.status === 'revealed' && (prize.winners?.length ?? 0) > 0
  const winners = revealed ? prize!.winners! : NOBODY
  const key = prize?.key ?? null

  // the board asks again every two seconds and gets new objects each time: everything below hangs on who, never on which object
  const fieldSig = field.map(idOf).join('|')
  const winSig = winners.map(idOf).join('|')
  const spots = useMemo(() => wallSpots(field.length, s), [field.length, s])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const wins = useMemo(() => winners.map((w) => field.findIndex((c) => same(c, w))), [winSig, fieldSig])
  // the wave in which each face goes dark: drawn at random, never by rank, and the last wave takes everyone left at once
  const wave = useMemo(() => {
    const out = new Array<number>(field.length).fill(5)
    const others = shuffled(field.map((_, i) => i).filter((i) => !wins.includes(i)))
    const cuts = [0.14, 0.31, 0.52, 0.74]
    others.forEach((i, k) => { const share = (k + 1) / others.length; out[i] = 1 + cuts.filter((c) => share > c).length })
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wins, fieldSig])

  // the whole reveal plays only when this board watched this prize being held back
  const held = useRef<PrizeKey | null>(null)
  useEffect(() => { if (prize && !revealed) held.current = prize.key }, [prize, revealed])
  const marks = revealed && held.current === key && !still() ? REVEAL : ARRIVE
  const step = useSteps(revealed, marks, key)
  useEffect(() => { if (step >= 8) held.current = null }, [step])

  const mode = cur === 'all' ? 'all' : !prize ? 'open' : !revealed ? 'hold' : step < 5 ? 'cut' : step < 6 ? 'one' : 'hero'

  // one light moves across the wall while the room waits, faster once the lights start going out
  const [lit, setLit] = useState(-1)
  useEffect(() => {
    if (mode !== 'hold' && mode !== 'cut') { setLit(-1); return }
    const alive = wave.map((_, i) => i).filter((i) => mode === 'hold' || wins.includes(i) || wave[i] > step)
    if (alive.length < 2) return
    const hop = () => setLit((was) => { let n = was; while (n === was) n = alive[Math.floor(Math.random() * alive.length)]; return n })
    hop()
    const id = window.setInterval(hop, mode === 'cut' ? 150 : 640)
    return () => clearInterval(id)
  }, [mode, step, wave, wins])

  const from = wins.map((i) => (i >= 0 ? spots[i] : null))
  const onWall = mode === 'hold' || mode === 'cut' || mode === 'one'
  return (
    <div className={cn('aw', tall && 'tall')} data-testid="board-awards" data-mode={mode}>
      <div className="aw-frame">
        {/* the prize, small: beside the brand while the wall is up, and over the winners of a tie */}
        {prize && <p className={cn('aw-top', !(onWall || (mode === 'hero' && winners.length > 1)) && 'gone')}><span className="aw-tab">{PRIZES[prize.key].title}</span></p>}

        <div className="aw-wall" data-phase={mode} data-testid={onWall ? 'board-prize' : mode === 'open' ? 'board-podium' : undefined}>
          {field.map((c, i) => {
            const sp = spots[i]
            const won = revealed && wins.includes(i)
            return (
              <span key={idOf(c)} className={cn('aw-tile', i === lit && 'lit', revealed && !won && wave[i] <= step && 'out', won && step >= 5 && 'won')}
                style={{ left: U(sp.x), top: U(sp.y), width: U(sp.d), height: U(sp.d), '--in': `${sp.delay}ms`, '--sweep': `${Math.round((sp.x + sp.y * 0.7) * 38)}ms` } as CSSProperties}>
                <Face card={c} />
              </span>
            )
          })}
        </div>

        {/* before the first prize: the class, and the three prizes waiting under it */}
        <p className={cn('aw-prizes', mode !== 'open' && 'gone')}>{PRIZE_ORDER.map((k) => <span key={k} className="aw-tab quiet">{PRIZES[k].title}</span>)}</p>

        {mode === 'hero' && prize && (winners.length === 1
          ? <Solo key={winSig} prize={prize.key} w={winners[0]} detail={prize.detail} s={s} from={from[0]} step={step} />
          : <Tie key={winSig} prize={prize.key} winners={winners} detail={prize.detail} s={s} from={from} step={step} />)}
        {mode === 'all' && <All prizes={PRIZE_ORDER.map((k) => awards.prizes.find((p) => p.key === k)).filter((p): p is Prize => !!p)} s={s} />}
      </div>
    </div>
  )
}
