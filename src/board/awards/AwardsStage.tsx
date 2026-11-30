import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { Awards, Card, Prize, PrizeKey, Winner } from '@/lib/api'
import { initials, usd } from '@/lib/format'
import { PRIZES } from '@/lib/prizes'
import { cn } from '@/lib/utils'
import './awards.css'

// THE AWARDS, on the room's board. The winner is the show: a builder's face and a venture's name fill the screen,
// and the prize is a small tab. The board learns who won only at the host's second tap, so nothing here can leak:
// while a prize is held back this file has every builder's face and no winner at all.
//
// Two ways to stage it, same inputs:
//   wall  the whole class on the board; the lights go out until one face is left, and it takes the screen
//   reel  one great ring; every face runs through it, it goes dark, and the winner lands in it

export type AwardsConcept = 'wall' | 'reel'

/** A length in board units: one hundredth of the 16:9 frame's width. */
const U = (n: number) => `calc(var(--u) * ${n})`

function shuffled<T>(list: T[]): T[] {
  const a = list.slice()
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a
}

const same = (c: Card, w: Winner) => (w.n != null && c.n != null ? c.n === w.n : c.name === w.name && (c.builder ?? null) === (w.builder ?? null))

/** How a winner reads for each prize: who is big, what sits under them. Most Spark points is a person's prize. */
function winnerLines(prize: PrizeKey, w: Winner): { main: string; sub: string | null } {
  if (prize === 'spark') return { main: w.builder ?? w.name, sub: w.builder ? `Builder of ${w.name}` : null }
  return { main: w.name, sub: w.builder ? `Built by ${w.builder}` : null }
}

function Face({ card }: { card: Pick<Card, 'photo' | 'name' | 'builder'> }) {
  const [broken, setBroken] = useState(false)
  useEffect(() => setBroken(false), [card.photo])
  return card.photo && !broken
    ? <img src={card.photo} alt="" draggable={false} onError={() => setBroken(true)} />
    : <b aria-hidden="true">{initials(card.builder ?? card.name)}</b>
}

/** Walks through a list of moments (milliseconds after `on` turns true) and says which one the scene has reached. */
function useSteps(on: boolean, marks: readonly number[]): number {
  const [step, setStep] = useState(0)
  useEffect(() => {
    if (!on) { setStep(0); return }
    const ids = marks.map((ms, i) => window.setTimeout(() => setStep((s) => Math.max(s, i + 1)), ms))
    return () => ids.forEach((id) => clearTimeout(id))
    // the marks never change while a prize is on the board
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on])
  return step
}

/** Counts from zero to the target once, easing out, so the last digits land slowly. */
function useCountUp(target: number, ms: number, on: boolean) {
  const [v, setV] = useState(0)
  useEffect(() => {
    if (!on) { setV(0); return }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setV(target); return }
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
/** Every way to break a name into `n` lines at its spaces; the best is the one whose longest line is shortest. */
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

/** The name as big as its column allows: one line when it is short, two or three when it is long. Sizes in board units. */
function fitName(name: string, col: number): { lines: string[]; size: number } {
  const words = name.trim().split(/\s+/)
  const caps = [15, 8.8, 5.9]   // the tallest each count of lines may stand and still leave room for the builder and the figure
  let pick = { lines: [name], size: 0 }
  for (let n = 1; n <= 3; n++) {
    const lines = breakInto(words, n)
    if (lines.length < n) break
    const longest = Math.max(...lines.map((l) => l.length), 2)
    const size = Math.min(caps[n - 1], col / (longest * 0.6))
    if (size > pick.size + 0.2) pick = { lines, size }
  }
  return pick
}

function parseDetail(detail?: string): { n: number; unit: string } | null {
  const m = /^\s*([\d,]+)\s*(.*)$/.exec(detail ?? '')
  if (!m) return null
  const n = Number(m[1].replace(/,/g, ''))
  return Number.isFinite(n) && n > 0 ? { n, unit: m[2] } : null
}

/** The one figure the room ever sees: the winner's own, and only once they are named. */
function Figure({ prize, w, detail, on }: { prize: PrizeKey; w: Winner; detail?: string; on: boolean }) {
  const money = prize === 'judgment' && w.total !== undefined ? w.total : null
  const counted = money === null ? parseDetail(detail) : null
  const v = useCountUp(money ?? counted?.n ?? 0, 1500, on)
  if (money === null && !counted) return detail ? <div className={cn('aw-figure', on && 'in')}><p className="aw-unit lone">{detail}</p></div> : null
  return (
    <div className={cn('aw-figure', on && 'in')} data-testid="board-figure">
      <p className="aw-fig">{money !== null ? usd(v) : v.toLocaleString('en-US')}</p>
      <p className="aw-unit">{money !== null ? 'builder credits' : counted!.unit}</p>
    </div>
  )
}

/** The words beside the winner's face: the prize as a small tab, the name as big as it goes, who built it, the figure. */
function Words({ prize, w, detail, on, figure }: { prize: PrizeKey; w: Winner; detail?: string; on: boolean; figure: boolean }) {
  const { main, sub } = winnerLines(prize, w)
  const { lines, size } = useMemo(() => fitName(main, 48), [main])
  return (
    <div className={cn('aw-words', on && 'in')}>
      <p className="aw-tab">{PRIZES[prize].title}</p>
      <h1 className="aw-name" style={{ fontSize: U(Number(size.toFixed(2))) }} data-testid="board-winner">
        {lines.map((l, i) => <span key={i} className="aw-line"><span style={{ animationDelay: `${i * 90}ms` }}>{l}</span></span>)}
      </h1>
      <span className="aw-rule" />
      {sub && <p className="aw-by">{sub}</p>}
      <Figure prize={prize} w={w} detail={detail} on={figure} />
    </div>
  )
}

/** The course's mark as a frame: the ring, the ember on top, and a builder's face where the peak would be. */
function Portrait({ cards, show, className, style, beat }: { cards: Card[]; show: number; className?: string; style?: CSSProperties; beat?: number }) {
  return (
    <div className={cn('aw-portrait', className)} style={style} data-beat={beat}>
      <span className="aw-ring" />
      <span className="aw-disc">
        {cards.map((c, i) => <span key={i} className={cn('aw-layer', i === show && 'on')}><Face card={c} /></span>)}
      </span>
      <span className="aw-orbit"><span className="aw-ember" /></span>
    </div>
  )
}

/** The cut to the winner: one flash behind the face, one bar of light across the frame, a ring of rays. Once. */
function Cut({ x }: { x: number }) {
  const rays = useMemo(() => Array.from({ length: 26 }, (_, i) => ({ a: (360 / 26) * i + Math.random() * 8, l: 9 + Math.random() * 13, t: Math.round(Math.random() * 120) })), [])
  return (
    <span className="aw-cut" aria-hidden="true" style={{ '--cx': x } as CSSProperties}>
      <i className="aw-flash" />
      <i className="aw-wipe" />
      <span className="aw-rays">{rays.map((r, i) => <i key={i} style={{ '--a': `${r.a.toFixed(1)}deg`, '--l': r.l.toFixed(1), '--t': `${r.t}ms` } as CSSProperties} />)}</span>
    </span>
  )
}

type MomentProps = { prize: PrizeKey; field: Card[]; winners: Winner[] | null; detail?: string; full: boolean }

// ------------------------------------------------------------------------------------------------ A: the wall
/** Where each face sits on the wall: rows nested like a honeycomb, sized to fill the frame under the top bar. */
function wallSpots(n: number): { x: number; y: number; d: number; delay: number }[] {
  const rows = n <= 10 ? 2 : n <= 21 ? 3 : 4
  const per = Math.ceil(n / rows)
  const pitch = Math.min(13, 91 / (per + 0.5), 40 / (0.87 + (rows - 1) * 0.88))
  const d = pitch * 0.87, dy = pitch * 0.88, cy = 31.4
  const left = 50 - ((per - 0.5) * pitch) / 2
  return Array.from({ length: n }, (_, i) => {
    const r = Math.floor(i / per), k = i % per
    const count = r === rows - 1 ? n - per * (rows - 1) : per
    const start = count === per ? left + (r % 2 ? pitch / 2 : 0) : left + ((r - 1) % 2 ? pitch / 2 : 0) + ((per - count) / 2) * pitch
    const x = start + k * pitch, y = cy + (r - (rows - 1) / 2) * dy
    return { x, y, d, delay: Math.round(Math.hypot(x - 50, (y - cy) * 1.5) * 11) }
  })
}

// 1 to 4: the lights go out in four waves. 5: one face is left. 6: it takes the screen. 7: the name. 8: the figure.
const WALL = [80, 640, 1140, 1580, 2800, 4300, 5150, 5700] as const
const WALL_SHORT = [0, 0, 0, 0, 0, 40, 520, 1050] as const

function Wall({ prize, field, winners, detail, full }: MomentProps) {
  const spots = useMemo(() => wallSpots(field.length), [field.length])
  const revealed = !!winners
  const wins = useMemo(() => (winners ?? []).map((w) => field.findIndex((c) => same(c, w))).filter((i) => i >= 0), [winners, field])
  // the wave in which each face goes dark: drawn at random, never by rank, and the last wave takes everyone left at once
  const wave = useMemo(() => {
    const out = new Array<number>(field.length).fill(5)
    const others = shuffled(field.map((_, i) => i).filter((i) => !wins.includes(i)))
    const cuts = [0.14, 0.31, 0.52, 0.74]
    others.forEach((i, k) => { const share = (k + 1) / others.length; out[i] = 1 + cuts.filter((c) => share > c).length })
    return out
  }, [wins, field])
  const step = useSteps(revealed, full ? WALL : WALL_SHORT)

  // one light moves across the wall while the room waits, faster once the lights start going out
  const [lit, setLit] = useState(-1)
  useEffect(() => {
    if (step >= 5) { setLit(-1); return }
    const alive = field.map((_, i) => i).filter((i) => !revealed || wins.includes(i) || wave[i] > step)
    if (alive.length < 2) return
    const hop = () => setLit((was) => { let n = was; while (n === was) n = alive[Math.floor(Math.random() * alive.length)]; return n })
    hop()
    const id = window.setInterval(hop, revealed ? 150 : 640)
    return () => clearInterval(id)
  }, [revealed, step, field, wave, wins])

  const w = winners?.[0] ?? null
  const from = wins.length ? spots[wins[0]] : null
  return (
    <>
      <p className={cn('aw-top', step >= 6 && 'gone')}><span className="aw-tab">{PRIZES[prize].title}</span></p>
      <div className="aw-wall" data-phase={!revealed ? 'hold' : step < 5 ? 'cut' : step < 6 ? 'one' : 'hero'} data-testid="board-prize">
        {field.map((c, i) => {
          const s = spots[i]
          const won = wins.includes(i)
          return (
            <span key={i} className={cn('aw-tile', i === lit && 'lit', revealed && !won && wave[i] <= step && 'out', won && step >= 5 && 'won')}
              style={{ left: U(s.x), top: U(s.y), width: U(s.d), height: U(s.d), animationDelay: `${s.delay}ms` }}>
              <Face card={c} />
            </span>
          )
        })}
      </div>
      {w && step >= 6 && (
        <div className="aw-hero" data-testid="board-reveal">
          <Cut x={25} />
          <Portrait cards={[w]} show={0} className="won fly"
            style={{ '--fx': from ? (from.x - 25).toFixed(2) : '25', '--fy': from ? (from.y - 31).toFixed(2) : '0', '--fs': from ? (from.d / 34).toFixed(3) : '0.3' } as CSSProperties} />
          <Words prize={prize} w={w} detail={detail} on={step >= 7} figure={step >= 8} />
        </div>
      )}
    </>
  )
}

// ------------------------------------------------------------------------------------------------ B: the reel
// 1: the reel runs flat out. 2: dark, the ring alone. 3: the winner lands in it. 4: the name. 5: the figure.
const REEL = [0, 2000, 3200, 4050, 4650] as const
const REEL_SHORT = [0, 0, 40, 520, 1050] as const

function Reel({ prize, field, winners, detail, full }: MomentProps) {
  const revealed = !!winners
  const order = useMemo(() => shuffled(field.map((_, i) => i)), [field])
  const step = useSteps(revealed, full ? REEL : REEL_SHORT)
  const running = !revealed || step < 2
  const [at, setAt] = useState(0)
  useEffect(() => {
    if (!running || order.length < 2) return
    const id = window.setInterval(() => setAt((k) => (k + 1) % order.length), revealed ? 70 : 340)
    return () => clearInterval(id)
  }, [running, revealed, order.length])

  const w = winners?.[0] ?? null
  const cards = useMemo(() => (w ? [...field, w] : field), [field, w])
  const landed = !!w && step >= 3
  return (
    <>
      <p className={cn('aw-top', step >= 4 && 'gone')}><span className="aw-tab">{PRIZES[prize].title}</span></p>
      <div className="aw-reel" data-phase={!revealed ? 'hold' : step < 2 ? 'spin' : step < 3 ? 'dark' : 'hero'} data-testid={landed ? 'board-reveal' : 'board-prize'}>
        <span className="aw-ripples" aria-hidden="true"><i /><i /><i /></span>
        {landed && <Cut x={50} />}
        <Portrait cards={cards} show={running ? order[at] : landed ? field.length : -1} beat={running ? at % 2 : undefined}
          className={cn(step < 4 && 'mid', landed && 'won land')} />
        {w && landed && <Words prize={prize} w={w} detail={detail} on={step >= 4} figure={step >= 5} />}
      </div>
    </>
  )
}

// ------------------------------------------------------------------------------------------------ the stage
function PrizeMoment({ p, field, concept }: { p: Prize; field: Card[]; concept: AwardsConcept }) {
  const revealed = p.status === 'revealed' && !!p.winners?.length
  // the whole reveal plays only when this board watched the prize being held back; a board opened later goes straight to the winner
  const full = useRef(!revealed).current
  const View = concept === 'reel' ? Reel : Wall
  return <View prize={p.key} field={field} winners={revealed ? p.winners! : null} detail={p.detail} full={full} />
}

/** The awards on the board. `awards` is what the board already receives; `field` is every venture's card (name, builder, face). */
export function AwardsStage({ awards, field, concept = 'wall' }: { awards: Awards; field: Card[]; concept?: AwardsConcept }) {
  const cur = awards.current
  const p = cur && cur !== 'all' ? awards.prizes.find((x) => x.key === cur) ?? null : null
  return (
    <div className="aw" data-testid="board-awards" data-concept={concept}>
      <div className="aw-frame">
        {p && <PrizeMoment key={`${p.key}-${concept}`} p={p} field={field} concept={concept} />}
      </div>
    </div>
  )
}
