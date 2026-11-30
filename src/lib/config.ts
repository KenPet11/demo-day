// The database's public address and public key. Both are meant to be in the browser:
// every table is closed to this key, and each function checks the caller's own code or link.
export const SUPABASE_URL = 'https://iazhmaexqiumxxxkmtaz.supabase.co'
export const SUPABASE_KEY = 'sb_publishable_v7I28MFO2b9itCUNS5jynQ_TukYvsJY'
export const ROUND_TIMES: Record<number, string> = { 1: '3:45 PM', 2: '4:08 PM' }
export const EVENT_DATE = 'Tuesday, December 1'
// Midnight Eastern as Demo Day begins. Until then the guide says its profiles are still being updated.
export const EVENT_DAY_STARTS = Date.parse('2026-12-01T00:00:00-05:00')
