import { SUPABASE_KEY, SUPABASE_URL } from './config'

/** A venture's page as written for a guest who knows nothing about the course: what it is, why anyone wants it,
 *  a sign it works, who does what, the business, and what happens at the table. Every part is optional: a page
 *  with less to say shows less. In `business.text`, a figure between two asterisks pairs (**$100**) is shown in gold. */
export type Story = {
  /** the name the builder goes by, where it is not their first name (a Samuel who goes by "Sam") */
  goes_by?: string | null
  line?: string | null
  why?: string | null
  proof?: {
    says: string
    /** two or three amounts drawn to scale, the last one the venture's own (gold) */
    bars?: { label: string; value: number; text: string }[] | null
    /** or one figure a stranger understands at once */
    figure?: { value: string; label: string } | null
    note?: string | null
  } | null
  steps_title?: string | null
  /** in order; `decision` marks the step where a person's judgment decides, with the reason it stays with them;
   *  `by` names who that is when it is not the builder ("The student", "An attorney") */
  steps?: { who: 'ai' | 'person' | 'tool'; text: string; decision?: boolean; why?: string | null; by?: string | null }[] | null
  business?: { text: string; note?: string | null } | null
  table?: { text: string; takes?: string | null } | null
  /** one thing the builder learned, told from their own weekly reflections */
  learned?: string | null
  /** one sentence on what they gave the class, from the Class Board's Spark entries; shown after what Spark is */
  gave?: string | null
}

export type Venture = {
  n: number; code: string; round: 1 | 2; name: string | null; builder: string | null; partners: string | null
  /** The page written for guests. Absent until it is loaded; the page then shows the name, the builder and the buttons only. */
  story?: Story | null
  /** the builder's Spark on the Class Board when the page's content was loaded */
  spark?: number | null
  objective: string | null; job: string | null; job_time: string | null; video: string | null
  cx_url: string | null; cx_text: string | null; photo: string | null; pitching: boolean; pitch_order: number | null
  /** This builder audits the course: the venture takes feedback, not money, and is never in the final pitches. */
  feedback_only?: boolean
  /** The builder is not here today (the host marked it): the page says so, and the venture takes no money, no vote and no pitch. */
  away?: boolean
  /** The builder's LinkedIn profile, from the class roster: their name links to it. */
  linkedin?: string | null
  /** A frame of their pitch video, served like the faces: a signed address that only the guide hands out. */
  thumb?: string | null
  /** The venture's page as written for a guest (spine/profiles/SCHEMA.md). The database calls the column canvas. */
  canvas?: Profile | null
}
/** One fact on a venture's page: a plain line, or a figure with the line as its caption. */
export type Fact = { figure?: string | null; text: string; why?: string | null; takes?: string | null }
export type Profile = {
  lead?: { text: string } | null
  numbers?: { value: string; caption: string }[] | null
  who_its_for?: Fact | null; ai_alone?: Fact | null; person_decides?: Fact | null; how_checked?: Fact | null; what_it_knows?: Fact | null
  sets_apart?: Fact | null; demand?: Fact | null; money?: Fact | null; team?: Fact | null; at_the_table?: Fact | null
}
export type Round = { round: number; label: string; opens_at: string | null; closes_at: string | null; open: boolean }
// students_by_link: the host's one setting. When true, a student's account opens only from their own link.
export type Guide = {
  ok: true; now: string; updated_at: string | null; rounds: Round[]; ventures: Venture[]; students_by_link?: boolean
  /** Students with no venture of their own: on the wall of faces at the awards. A name and a picture, nothing else. */
  classmates?: { name: string; photo: string | null }[]
  /** the class's lowest and highest Spark. Carried so a comparison can be switched on in one place; the page does not draw it today. */
  spark_class?: { low: number; high: number; median?: number } | null
}
export type Person = { name: string; role: 'student' | 'guest' | 'judge'; venture: number | null; walk_round: number | null; has_email?: boolean }
export type Bet = { venture: number; round: number; amount: number; reason: string; followup: boolean; contact: string | null; at: string }
export type AccountRound = Round & { money: number; spent: number; left: number; top_cap: number; other_cap: number }
export type Account = {
  ok: true; now: string; person: Person; rounds: AccountRound[]; investments: Bet[]; blocked: number[]
  notes: { venture: number; body: string }[]
  /** Best customer experience: whether voting is open, and where this person's one vote is. Never anyone else's, never a count. */
  cx?: { state: 'not_open' | 'open' | 'closed'; vote: number | null }
}
export type Fail = { ok: false; code: string; message: string; left?: number; cap?: number }
export type Result<T> = T | Fail

/** The clock everyone shares: the server's, never the phone's. */
let skew = 0
export const serverNow = () => Date.now() + skew

async function call<T>(name: string, args: Record<string, unknown>, tries: number): Promise<Result<T>> {
  let last: Fail = { ok: false, code: 'offline', message: "Can't reach Demo Day. Check your connection and try again." }
  for (let i = 0; i < tries; i++) {
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), 12000)
    try {
      const sent = Date.now()
      const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
        method: 'POST',
        headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
        signal: ctl.signal,
      })
      clearTimeout(timer)
      if (res.ok) {
        const data = await res.json()
        if (data && typeof data.now === 'string') {
          const got = Date.now()
          skew = Date.parse(data.now) + (got - sent) / 2 - got
        }
        return data as Result<T>
      }
      if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
        return { ok: false, code: 'refused', message: 'Demo Day refused that. Reload and try again.' }
      }
      last = { ok: false, code: 'busy', message: 'Demo Day is busy. Trying again.' }
    } catch {
      clearTimeout(timer)
    }
    if (i < tries - 1) await new Promise((r) => setTimeout(r, 500 * (i + 1) + Math.random() * 400))
  }
  return last
}

// Reads retry freely. A bet is safe to send twice: one bet per venture, and a new amount replaces the old one.
export const api = {
  enter: (key: string) => call<{ ok: true; kind: 'person' | 'venture' | 'door' | 'password'; person?: Person; venture?: number }>('enter', { p_key: key }, 3),
  guide: (key: string) => call<Guide>('guide', { p_key: key }, 3),
  roster: (key: string) => call<{ ok: true; people: { id: string; name: string }[] }>('roster', { p_key: key }, 3),
  claim: (key: string, person: string) => call<{ ok: true; token: string; person: Person }>('claim', { p_key: key, p_person: person }, 3),
  join: (key: string, name: string) => call<{ ok: true; token: string; person: Person; notice?: string }>('join', { p_key: key, p_name: name }, 3),
  me: (token: string) => call<Account>('me', { p_token: token }, 2),
  invest: (token: string, venture: number, amount: number, reason: string, followup: boolean, contact: string | null) =>
    call<Account>('invest', { p_token: token, p_venture: venture, p_amount: amount, p_reason: reason, p_followup: followup, p_contact: contact }, 3),
  note: (token: string, venture: number, body: string) => call<Account>('note', { p_token: token, p_venture: venture, p_body: body }, 3),
  // one vote a person for Best customer experience; null takes it back. Safe to send twice.
  cxVote: (token: string, venture: number | null) => call<Account>('cx_vote', { p_token: token, p_venture: venture }, 3),
  // the room's board: opens with anything that opens the guide, or the host key
  board: (key: string) => call<Board>('board', { p_key: key }, 2),
}

// ---------------------------------------------------------------- the room's board and the host screen
export type PrizeKey = 'cx' | 'spark' | 'judgment'
export type Card = { n?: number; name: string; builder?: string | null; photo?: string | null; round?: number }
export type Winner = Card & { total?: number; room?: number; judges?: number; backers?: number }
/** winners and detail are only there once the host has revealed the prize (the host screen always gets them). */
export type Prize = { key: PrizeKey; status: 'hidden' | 'named' | 'revealed'; winners?: Winner[]; detail?: string; by?: 'hand' | 'count' | null }
export type Awards = { current: PrizeKey | 'all' | null; prizes: Prize[] }
export type Pitch = Card & { phase: 'up' | 'pitch' | 'questions'; ends_at?: string; minutes?: number; objective: string | null; order: number | null; of: number; thumb?: string | null; lead?: string | null }
export type PracticeBet = Card & { amount: number; reason: string; who: string }
export type Practice = { on: true; bet: PracticeBet | null } | null
export type Scene = 'welcome' | 'round' | 'lineup' | 'pitch' | 'practice' | 'awards'
export type Board = {
  ok: true; now: string; scene: Scene; round: number | null; rounds: Round[]; ventures: number
  lineup: (Card & { order: number })[]; pitch: Pitch | null; practice: Practice; awards: Awards
}
export type HostVenture = { n: number; name: string; builder: string | null; round: 1 | 2; photo: string | null; pitching: boolean; pitch_order: number | null; feedback_only?: boolean; away?: boolean }
export type HostState = {
  ok: true; now: string; rounds: Round[]
  stage: { scene?: Scene; round?: number; pitch?: { n: number; phase: 'up' | 'pitch' | 'questions'; ends_at?: string } }
  practice: Practice; prizes: Awards
  /** the ventures she chose ahead from the pitch videos, in her order: they pitch whatever the room's money does */
  picks?: number[]
  /** the vote for Best customer experience: whether it is open, how many have voted, who leads (host only) */
  cx?: { state: 'not_open' | 'open' | 'closed'; voted: number; top: { n: number; votes: number }[] }
  judges: { name: string; present: boolean; share: number; placed: number }[]
  ventures: HostVenture[]
  /** students in the class with no venture of their own: still part of any list of the class */
  classmates?: string[]
  counts: { students: number; guests: number; backers: number; bets: number; placed?: number }
  students_by_link: boolean
}
export type Totals = { ok: true; ventures: { n: number; name: string; builder: string | null; round: number; pitching: boolean; feedback_only?: boolean; room: number; judges: number; total: number; backers: number }[] }
/** The pitch list as it builds itself: her picks, then the room's top four. Nothing is announced by asking for it. */
export type Proposal = { ok: true; picks: number[]; top: { n: number; room: number; backers: number }[]; tied: number[]; list: number[]; round_two_locked: boolean }
type Ok = { ok: true }

/** What only the host key opens. A tap is sent once: a second start would restart a clock. */
export const hostApi = {
  state: (h: string) => call<HostState>('host_state', { p_host: h }, 2),
  guide: (h: string) => call<Guide>('host_guide', { p_host: h }, 3),
  totals: (h: string) => call<Totals>('host_totals', { p_host: h }, 2),
  round: (h: string, round: number, action: 'start' | 'stop' | 'extend' | 'reset', minutes: number | null = 22) =>
    call<Ok>('host_round', { p_host: h, p_round: round, p_action: action, p_minutes: minutes }, 1),
  pitching: (h: string, ns: number[]) => call<Ok>('host_pitching', { p_host: h, p_ns: ns }, 1),
  picks: (h: string, ns: number[]) => call<{ ok: true; picks: number[] }>('host_picks', { p_host: h, p_ns: ns }, 1),
  propose: (h: string) => call<Proposal>('host_propose', { p_host: h }, 2),
  present: (h: string, name: string, present: boolean) => call<Ok>('host_present', { p_host: h, p_name: name, p_present: present }, 1),
  judge: (h: string, name: string, newName: string) => call<Ok>('host_judge', { p_host: h, p_name: name, p_new_name: newName }, 1),
  /** A builder who is not here today: the venture's page says so and it takes no money, no vote and no pitch. Off brings it back. */
  away: (h: string, n: number, away: boolean) => call<Ok>('host_away', { p_host: h, p_n: n, p_on: away }, 1),
  stage: (h: string, scene: 'welcome' | 'round' | 'lineup' | 'awards', round?: number) => call<Ok>('host_stage', { p_host: h, p_scene: scene, p_round: round ?? null }, 1),
  pitch: (h: string, n: number, phase: 'up' | 'pitch' | 'questions' | 'off', minutes = 3) => call<{ ok: true; judges_opened?: boolean }>('host_pitch', { p_host: h, p_n: n, p_phase: phase, p_minutes: minutes }, 1),
  practice: (h: string, action: 'on' | 'bet' | 'clear' | 'off', bet?: { venture: number; amount: number; reason: string; who?: string }) =>
    call<{ ok: true; practice: Practice }>('host_practice', { p_host: h, p_action: action, p_venture: bet?.venture ?? null, p_amount: bet?.amount ?? null, p_reason: bet?.reason ?? null, p_who: bet?.who ?? null }, 1),
  prize: (h: string, prize: PrizeKey | null, action: 'set' | 'name' | 'reveal' | 'hide' | 'all' | 'title', winners?: ({ n: number } | { name: string })[], detail?: string) =>
    call<{ ok: true; prizes: Awards }>('host_prize', { p_host: h, p_prize: prize, p_action: action, p_winners: winners ?? null, p_detail: detail ?? null }, 1),
  linkOnly: (h: string, on: boolean) => call<{ ok: true; students_by_link: boolean }>('host_link_only', { p_host: h, p_on: on }, 1),
}
