import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useStore } from '@/app/store'
import { Button } from '@/components/ui/button'
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from '@/components/ui/drawer'
import { Input } from '@/components/ui/input'
import { api } from '@/lib/api'
import { session } from '@/lib/session'
import { cn } from '@/lib/utils'

/** Asked once per browser: a student picks their name, a mentor or guest types theirs. */
export function Who() {
  const { whoOpen, askWho, identify } = useStore()
  const [mode, setMode] = useState<'guest' | 'student'>('guest')
  const [name, setName] = useState('')
  const [people, setPeople] = useState<{ id: string; name: string }[] | null>(null)
  const [q, setQ] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!whoOpen || mode !== 'student' || people) return
    const key = session.key
    if (key) void api.roster(key).then((r) => { if (r.ok) setPeople(r.people); else setError(r.message) })
  }, [whoOpen, mode, people])

  const matches = useMemo(() => (people ?? []).filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase())), [people, q])

  async function join(e: FormEvent) {
    e.preventDefault()
    const key = session.key
    if (!key || busy) return
    setBusy(true); setError(null)
    const r = await api.join(key, name)
    setBusy(false)
    if (r.ok) await identify(r.token); else setError(r.message)
  }
  async function claim(id: string) {
    const key = session.key
    if (!key || busy) return
    setBusy(true); setError(null)
    const r = await api.claim(key, id)
    setBusy(false)
    if (r.ok) await identify(r.token); else setError(r.message)
  }

  return (
    <Drawer open={whoOpen} onOpenChange={(o) => askWho(o)}>
      <DrawerContent className="mx-auto max-h-[92dvh] max-w-lg border-line-strong bg-surface">
        <DrawerHeader className="items-start px-5 pt-5 !text-left">
          <DrawerTitle className="display text-title">Who is backing?</DrawerTitle>
          <DrawerDescription className="text-small text-ink-muted">Your name goes with your money and your reasons. Builders see who backed them.</DrawerDescription>
        </DrawerHeader>
        <div className="px-5 pb-8">
          <div role="tablist" className="flex rounded-pill border border-line-strong bg-bg p-1">
            {([['guest', 'Mentor or guest'], ['student', 'Student in the class']] as const).map(([id, label]) => (
              <button key={id} role="tab" aria-selected={mode === id} onClick={() => { setMode(id); setError(null) }}
                className={cn('flex-1 rounded-pill py-2 text-small font-medium', mode === id ? 'bg-ink text-bg' : 'text-ink-muted')}>{label}</button>
            ))}
          </div>

          {mode === 'guest' ? (
            <form onSubmit={join} className="mt-5 space-y-3">
              <label htmlFor="who-name" className="block text-small text-ink-muted">Your full name</label>
              <Input id="who-name" value={name} onChange={(e) => { setName(e.target.value); setError(null) }} autoComplete="name" autoCapitalize="words" enterKeyHint="go"
                className="h-13 rounded-control border-line-strong bg-bg px-4 text-lead" />
              <Button type="submit" data-testid="join" disabled={busy || name.trim().length < 2} className="h-13 w-full rounded-control bg-cta text-lead font-semibold text-cta-ink hover:bg-cta-press">
                {busy ? 'Setting up' : 'Start backing ventures'}
              </Button>
              <p className="text-small text-ink-muted">You hold $1,000,000: $500,000 for each round. Judges: open the personal link Kendyl sent you.</p>
            </form>
          ) : (
            <div className="mt-5">
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find your name" aria-label="Find your name"
                className="h-12 rounded-control border-line-strong bg-bg px-4" />
              <ul className="mt-2 max-h-[42dvh] overflow-y-auto overscroll-contain">
                {matches.map((p) => (
                  <li key={p.id} className="border-b border-line">
                    <button disabled={busy} onClick={() => claim(p.id)} className="w-full py-3 text-left text-lead text-ink hover:text-money">{p.name}</button>
                  </li>
                ))}
                {people && matches.length === 0 && <li className="py-6 text-small text-ink-muted">No student by that name. Mentors and guests use the other tab.</li>}
                {!people && !error && <li className="py-6 text-small text-ink-muted">Loading the class list.</li>}
              </ul>
            </div>
          )}
          {error && <p role="alert" className="mt-3 text-small text-bad">{error}</p>}
        </div>
      </DrawerContent>
    </Drawer>
  )
}
