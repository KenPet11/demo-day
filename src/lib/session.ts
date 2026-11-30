// What this browser remembers, so leaving and coming back costs nothing.
// key: what opened the guide (the password, a code from the room, or a personal link).
// token: who this is, once known. guide: the last guide, painted at once while a fresh one loads.
const K = { key: 'dd.key', token: 'dd.token', guide: 'dd.guide', draft: 'dd.draft' } as const
const memory = new Map<string, string>()

function read(k: string): string | null {
  try { return localStorage.getItem(k) ?? memory.get(k) ?? null } catch { return memory.get(k) ?? null }
}
function write(k: string, v: string | null) {
  if (v === null) memory.delete(k); else memory.set(k, v)
  try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v) } catch { /* private mode: memory only */ }
}

export const session = {
  get key() { return read(K.key) },
  set key(v: string | null) { write(K.key, v) },
  get token() { return read(K.token) },
  set token(v: string | null) { write(K.token, v) },
  get guide() { const s = read(K.guide); try { return s ? JSON.parse(s) : null } catch { return null } },
  set guide(v: unknown) { write(K.guide, v ? JSON.stringify(v) : null) },
  draft(n: number): { amount?: number; reason?: string; followup?: boolean; contact?: string } {
    const s = read(`${K.draft}.${n}`); try { return s ? JSON.parse(s) : {} } catch { return {} }
  },
  setDraft(n: number, v: object | null) { write(`${K.draft}.${n}`, v ? JSON.stringify(v) : null) },
  clear() { write(K.key, null); write(K.token, null); write(K.guide, null) },
  /** Start over on this device: everything above, and every half-typed bet. Only this browser forgets. */
  forgetDevice() {
    this.clear()
    for (const k of [...memory.keys()]) if (k.startsWith(K.draft)) memory.delete(k)
    try { for (const k of Object.keys(localStorage)) if (k.startsWith(K.draft)) localStorage.removeItem(k) } catch { /* private mode: memory only */ }
  },
}
