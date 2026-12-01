export const usd = (n: number) => '$' + Math.round(n).toLocaleString('en-US')

/** $1M, $500K, $62.5K: for tight places. */
export function usdShort(n: number): string {
  if (n >= 1_000_000) return '$' + trim(n / 1_000_000) + 'M'
  if (n >= 1_000) return '$' + trim(n / 1_000) + 'K'
  return '$' + n
}
const trim = (x: number) => (Math.round(x * 100) / 100).toString()

export function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
export const pad2 = (n: number) => String(n).padStart(2, '0')
export const roundWord = (r: number) => (r === 1 ? 'one' : r === 2 ? 'two' : 'three')
export const initials = (name: string | null) => (name ?? '').split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase()
/** For finding a name whatever its accents: a search typed without them still finds it. Lower case, accents off. */
export const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
/** 1st, 2nd, 3rd, 4th ... 11th, 12th, 13th, 21st. */
export function ordinal(n: number): string {
  const t = n % 100
  if (t >= 11 && t <= 13) return `${n}th`
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
}
export const wordCount = (s: string) => s.trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length
