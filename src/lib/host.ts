// What a host's browser remembers. The host key arrives in the host link (#/host/<key>) or is typed once;
// it is never in the repo and never in the address bar after the first load.
const K = { key: 'dd.host', practice: 'dd.practice', tab: 'dd.host.tab', draft: 'dd.host.pitchers' } as const
const memory = new Map<string, string>()

function read(k: string): string | null {
  try { return localStorage.getItem(k) ?? memory.get(k) ?? null } catch { return memory.get(k) ?? null }
}
function write(k: string, v: string | null) {
  if (v === null) memory.delete(k); else memory.set(k, v)
  try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v) } catch { /* private mode: memory only */ }
}

export const hostSession = {
  get key() { return read(K.key) },
  set key(v: string | null) { write(K.key, v) },
  /** True while this phone is making the kickoff practice bet: the app runs on practice money. */
  get practice() { return read(K.practice) === '1' },
  set practice(v: boolean) { write(K.practice, v ? '1' : null) },
  get tab() { return read(K.tab) },
  set tab(v: string | null) { write(K.tab, v) },
  /** The pitchers being chosen, before they are announced: venture numbers in order. A list left over from a
   *  rehearsal is forgotten after six hours, so Tuesday never opens on Monday's practice list. */
  get pitchers(): number[] | null {
    try {
      const v = JSON.parse(read(K.draft) ?? 'null') as { at: number; ns: number[] } | null
      return v && Array.isArray(v.ns) && Date.now() - v.at < 6 * 3600_000 ? v.ns : null
    } catch { return null }
  },
  set pitchers(v: number[] | null) { write(K.draft, v ? JSON.stringify({ at: Date.now(), ns: v }) : null) },
}
