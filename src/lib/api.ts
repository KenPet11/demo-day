import { SUPABASE_KEY, SUPABASE_URL } from './config'

export type Venture = {
  n: number; code: string; round: 1 | 2; name: string | null; builder: string | null; partners: string | null
  objective: string | null; job: string | null; job_time: string | null; video: string | null
  cx_url: string | null; cx_text: string | null; photo: string | null; pitching: boolean; pitch_order: number | null
}
export type Round = { round: number; label: string; opens_at: string | null; closes_at: string | null; open: boolean }
// students_by_link: the host's one setting. When true, a student's account opens only from their own link.
export type Guide = { ok: true; now: string; updated_at: string | null; rounds: Round[]; ventures: Venture[]; students_by_link?: boolean }
export type Person = { name: string; role: 'student' | 'guest' | 'judge'; venture: number | null; walk_round: number | null; has_email?: boolean }
export type Bet = { venture: number; round: number; amount: number; reason: string; followup: boolean; contact: string | null; at: string }
export type AccountRound = Round & { money: number; spent: number; left: number; top_cap: number; other_cap: number }
export type Account = {
  ok: true; now: string; person: Person; rounds: AccountRound[]; investments: Bet[]; blocked: number[]
  notes: { venture: number; body: string }[]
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
}
