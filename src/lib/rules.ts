import type { Account, Venture } from './api'
import { usd } from './format'

// The rules live in the database (supabase/migrations/002_api.sql, function invest). This mirrors them so the
// screen can answer at once; the database still decides.
export type Limits = {
  round: number; money: number; left: number; cap: number; max: number
  here: number; bigElsewhere: boolean; judge: boolean
}

export function limits(account: Account, venture: Venture): Limits {
  const judge = account.person.role === 'judge'
  const round = judge ? 3 : venture.round
  const r = account.rounds.find((x) => x.round === round)
  const money = r?.money ?? 0
  const others = account.investments.filter((b) => b.round === round && b.venture !== venture.n)
  const left = money - others.reduce((s, b) => s + b.amount, 0)
  const quarter = judge ? money : Math.floor(money / 4)
  const half = judge ? money : Math.floor(money / 2)
  const bigElsewhere = !judge && others.some((b) => b.amount > quarter)
  const cap = bigElsewhere ? quarter : half
  return { round, money, left, cap, max: Math.max(0, Math.min(left, cap)), here: account.investments.find((b) => b.venture === venture.n)?.amount ?? 0, bigElsewhere, judge }
}

export type Standing = 'open' | 'not_open' | 'locked' | 'yours' | 'no_money' | 'not_pitching' | 'unknown'

export function standing(account: Account | null, venture: Venture, now: number, rounds: { round: number; opens_at: string | null; closes_at: string | null }[]): Standing {
  const judge = account?.person.role === 'judge'
  if (account?.blocked.includes(venture.n)) return 'yours'
  if (judge && !venture.pitching) return 'not_pitching'
  const roundNo = judge ? 3 : venture.round
  if (account && (account.rounds.find((r) => r.round === roundNo)?.money ?? 0) <= 0) return 'no_money'
  const r = rounds.find((x) => x.round === roundNo)
  if (!r?.opens_at || Date.parse(r.opens_at) > now) return 'not_open'
  if (r.closes_at && Date.parse(r.closes_at) <= now) return 'locked'
  return account ? 'open' : 'unknown'
}

/** What the line under the amount says, and whether the amount can go through. */
export function judgeAmount(amount: number, L: Limits): { ok: boolean; text: string } {
  const of = L.judge ? 'of your share' : 'this round'   // a judge holds a share, not a round
  // nothing typed yet: the most this venture can take from this person right now (what they hold is on the line above the pad)
  if (amount <= 0) return { ok: false, text: L.max > 0 ? `Up to ${usd(L.max)} on this one` : L.judge ? 'All of your share is placed' : 'All your money for this round is placed' }
  // say the limit that actually binds: the cap when it is the smaller one, what is left when that is
  if (amount > L.max && L.left <= 0) return { ok: false, text: L.judge ? 'All of your share is placed.' : 'All your money for this round is placed.' }
  if (amount > L.max && L.left <= L.cap) return { ok: false, text: `You only have ${usd(L.left)} left ${of}.` }
  if (amount > L.max && L.bigElsewhere) return { ok: false, text: `Your big bet is placed. The most on this one is ${usd(L.cap)}.` }
  if (amount > L.max) return { ok: false, text: `The most on one venture is ${usd(L.cap)}.` }
  return { ok: true, text: `Leaves you ${usd(L.left - amount)} ${of}` }
}

export function quickAmounts(L: Limits): number[] {
  const picks = L.judge ? [500_000, 1_000_000, 2_500_000] : [L.money / 20, L.money / 10, L.money / 4]
  return [...new Set(picks.map(Math.floor).filter((a) => a > 0 && a < L.max))]
}
