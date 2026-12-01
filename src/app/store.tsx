import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api, type Account, type Fail, type Guide, type Result } from '@/lib/api'
import { go, parse } from '@/lib/router'
import { session } from '@/lib/session'

type Kind = 'person' | 'venture' | 'door' | 'password'
export type Store = {
  phase: 'boot' | 'gate' | 'ready'
  kind: Kind | null
  token: string | null
  guide: Guide | null
  account: Account | null
  offline: boolean
  /** The Most Spark Points award has been revealed on the room's board. Until then a venture's page keeps the
   *  builder's place in the class to itself, so the award is a reveal (her word, 2026-12-01). */
  sparkOut: boolean
  badLink: boolean   // the address carried a personal link the database does not know
  whoOpen: boolean
  askWho: (open: boolean, then?: string) => void
  unlock: (password: string) => Promise<Fail | null>
  identify: (token: string) => Promise<void>
  refresh: () => Promise<void>
  invest: (venture: number, amount: number, reason: string, followup: boolean, contact: string | null) => Promise<Result<Account>>
  note: (venture: number, body: string) => Promise<Result<Account>>
  /** This person's one vote for Best customer experience; null takes it back. */
  vote: (venture: number | null) => Promise<Result<Account>>
  forget: () => void
  /** Forget this device and go back to the first screen. The person's account and bets on the server are untouched. */
  startOver: () => void
}
/** Exported so the host's practice mode can stand in for the store (src/host/Practice.tsx). */
export const Ctx = createContext<Store | null>(null)
export const useStore = () => {
  const s = useContext(Ctx)
  if (!s) throw new Error('store missing')
  return s
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Store['phase']>('boot')
  const [kind, setKind] = useState<Kind | null>(null)
  const [token, setToken] = useState<string | null>(null)
  const [guide, setGuide] = useState<Guide | null>(() => (session.key ? (session.guide as Guide | null) : null))
  const [account, setAccount] = useState<Account | null>(null)
  const [offline, setOffline] = useState(false)
  const [sparkOut, setSparkOut] = useState(false)
  const [badLink, setBadLink] = useState(false)
  const [whoOpen, setWhoOpen] = useState(false)
  const pendingCard = useRef<string | null>(null)
  const afterWho = useRef<string | null>(null)
  const busy = useRef(false)

  // Whether the Most Spark Points award is out, from the room's board (the key that opens the guide opens it too).
  // A read that fails changes nothing: the place stays as it was, hidden until a read says the award is revealed.
  const loadAwards = useCallback(async (key: string) => {
    const b = await api.board(key)
    if (b.ok) setSparkOut((b.awards?.prizes ?? []).some((p) => p.key === 'spark' && p.status === 'revealed'))
  }, [])

  const loadGuide = useCallback(async (key: string): Promise<'ok' | 'denied' | 'offline'> => {
    const g = await api.guide(key)
    if (g.ok) {
      setGuide(g); session.guide = g; setOffline(false)
      void loadAwards(key)
      return 'ok'
    }
    if (g.code === 'no_entry') return 'denied'
    setOffline(true)
    return 'offline'
  }, [loadAwards])

  const loadAccount = useCallback(async (t: string) => {
    const a = await api.me(t)
    if (a.ok) { setAccount(a); setOffline(false) }
    else if (a.code === 'who') { session.token = null; setToken(null); setAccount(null) }
    else setOffline(true)
  }, [])

  // First load: take whatever the address carries (a personal link, the door sign, a table card), then open.
  useEffect(() => {
    let dead = false
    ;(async () => {
      const route = parse(location.hash)
      let wantName = false
      if (route.name === 'link') {
        session.key = route.token.toLowerCase(); session.token = route.token.toLowerCase()
        go('', true)   // keep the personal link out of the address bar
      } else if (route.name === 'door') {
        if (!session.token) { session.key = route.code.toLowerCase(); wantName = true }
        go('', true)
      } else if (route.name === 'card') {
        if (!session.key) session.key = route.code.toLowerCase()
        pendingCard.current = route.code.toLowerCase()
      }
      const key = session.key
      if (!key) { if (!dead) setPhase('gate'); return }
      const [entered, loaded] = await Promise.all([api.enter(key), loadGuide(key)])
      if (dead) return
      if (loaded === 'denied') { session.clear(); setGuide(null); setBadLink(route.name === 'link'); setPhase('gate'); return }
      if (entered.ok) {
        setKind(entered.kind)
        if (entered.kind === 'person') session.token = key
      }
      const t = session.token
      if (t) { setToken(t); void loadAccount(t) }
      if (pendingCard.current) {
        const code = pendingCard.current
        const hit = (session.guide as Guide | null)?.ventures.find((v) => v.code === code)
        pendingCard.current = null
        go(hit ? `venture/${hit.n}` : '', true)
      }
      setPhase('ready')
      if (wantName && !t) setWhoOpen(true)
    })()
    return () => { dead = true }
  }, [loadAccount, loadGuide])

  // A personal link, the door sign or a table card opened in a tab where the app is ALREADY open only changes the
  // part of the address after the #, so the page does not load again and the first-load step above never sees it:
  // the person stayed whoever the tab already was. Load again, and the first-load step takes the new address.
  useEffect(() => {
    const on = () => { const r = parse(location.hash); if (r.name === 'link' || r.name === 'door' || r.name === 'card') location.reload() }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])

  const refresh = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    try {
      const key = session.key
      if (!key) return
      const t = session.token
      if (t) await loadAccount(t)
      const r = await loadGuide(key)
      if (r === 'denied') { session.clear(); setGuide(null); setAccount(null); setToken(null); setPhase('gate') }
    } finally { busy.current = false }
  }, [loadAccount, loadGuide])

  // Keep the clock, the balance and the profiles fresh; catch up the moment someone comes back to the tab.
  useEffect(() => {
    if (phase !== 'ready') return
    let n = 0
    const tick = () => {
      if (document.visibilityState !== 'visible') return
      n++
      const t = session.token
      if (t) void loadAccount(t)
      if (n % 4 === 0 || !t) { const k = session.key; if (k) void loadGuide(k) }
    }
    const id = setInterval(tick, 12000)
    const back = () => { if (document.visibilityState === 'visible') void refresh() }
    document.addEventListener('visibilitychange', back)
    window.addEventListener('online', back)
    window.addEventListener('pageshow', back)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', back); window.removeEventListener('online', back); window.removeEventListener('pageshow', back) }
  }, [phase, loadAccount, loadGuide, refresh])

  const unlock = useCallback(async (password: string) => {
    const key = password.trim().toLowerCase()
    const entered = await api.enter(key)
    if (!entered.ok) return entered
    session.key = key
    setKind(entered.kind)
    if (entered.kind === 'person') { session.token = key; setToken(key); void loadAccount(key) }
    const r = await loadGuide(key)
    if (r !== 'ok') return { ok: false as const, code: 'offline', message: "Can't reach Demo Day. Check your connection and try again." }
    setPhase('ready')
    // the password is the door sign without a camera (it is printed there): ask the name, as the scanned sign does
    if (entered.kind !== 'person' && !session.token) setWhoOpen(true)
    return null
  }, [loadAccount, loadGuide])

  const identify = useCallback(async (t: string) => {
    session.token = t; setToken(t); setWhoOpen(false)
    await loadAccount(t)
    if (afterWho.current) { const next = afterWho.current; afterWho.current = null; go(next) }
  }, [loadAccount])

  const askWho = useCallback((open: boolean, then?: string) => {
    afterWho.current = open ? then ?? null : null
    setWhoOpen(open)
  }, [])

  const invest = useCallback<Store['invest']>(async (venture, amount, reason, followup, contact) => {
    const t = session.token
    if (!t) return { ok: false, code: 'who', message: 'Tell us who you are first.' }
    const r = await api.invest(t, venture, amount, reason, followup, contact)
    if (r.ok) setAccount(r)
    return r
  }, [])

  const note = useCallback<Store['note']>(async (venture, body) => {
    const t = session.token
    if (!t) return { ok: false, code: 'who', message: 'Tell us who you are first.' }
    const r = await api.note(t, venture, body)
    if (r.ok) setAccount(r)
    return r
  }, [])

  const vote = useCallback<Store['vote']>(async (venture) => {
    const t = session.token
    if (!t) return { ok: false, code: 'who', message: 'Tell us who you are first.' }
    const r = await api.cxVote(t, venture)
    if (r.ok) setAccount(r)
    return r
  }, [])

  const forget = useCallback(() => { session.token = null; setToken(null); setAccount(null) }, [])
  const startOver = useCallback(() => {
    session.forgetDevice()
    setToken(null); setAccount(null); setGuide(null); setKind(null); setBadLink(false); setWhoOpen(false)
    go('', true)
    setPhase('gate')
  }, [])

  const value = useMemo<Store>(() => ({ phase, kind, token, guide, account, offline, sparkOut, badLink, whoOpen, askWho, unlock, identify, refresh, invest, note, vote, forget, startOver }),
    [phase, kind, token, guide, account, offline, sparkOut, badLink, whoOpen, askWho, unlock, identify, refresh, invest, note, vote, forget, startOver])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
