import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useStore } from '@/app/store'
import { Button } from '@/components/ui/button'
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from '@/components/ui/drawer'
import { Input } from '@/components/ui/input'
import { api } from '@/lib/api'
import { fold } from '@/lib/format'
import { session } from '@/lib/session'
import { cn } from '@/lib/utils'

/** Asked once per browser: a student picks their name, a mentor or guest types theirs.
 *  When the host has set students to come in only by their own link, there is no list of students here. */
export function Who() {
  const { whoOpen, askWho, identify, guide } = useStore()
  const linkOnly = !!guide?.students_by_link
  const [picked, setMode] = useState<'guest' | 'student'>('guest')
  const mode = linkOnly ? 'guest' : picked
  const [name, setName] = useState('')
  const [people, setPeople] = useState<{ id: string; name: string }[] | null>(null)
  const [q, setQ] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // a student's name typed at the door while students come in only by link: say so before going on as a guest
  const [asGuest, setAsGuest] = useState<{ token: string; name: string } | null>(null)

  useEffect(() => {
    if (!whoOpen || mode !== 'student' || people) return
    const key = session.key
    if (key) void api.roster(key).then((r) => { if (r.ok) setPeople(r.people); else setError(r.message) })
  }, [whoOpen, mode, people])
  useEffect(() => { if (!whoOpen) setAsGuest(null) }, [whoOpen])

  const matches = useMemo(() => (people ?? []).filter((p) => fold(p.name).includes(fold(q.trim()))), [people, q])

  async function join(e: FormEvent) {
    e.preventDefault()
    const key = session.key
    if (!key || busy) return
    setBusy(true); setError(null)
    const r = await api.join(key, name)
    setBusy(false)
    if (!r.ok) setError(r.message)
    else if (r.notice === 'student_name') setAsGuest({ token: r.token, name: r.person.name.replace(/ \(guest\)$/, '') })
    else await identify(r.token)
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
    <Drawer open={whoOpen} onOpenChange={(o) => askWho(o)} direction="top" repositionInputs={false}>
      <DrawerContent className="mx-auto max-w-lg overflow-y-auto border-line-strong bg-surface data-[vaul-drawer-direction=top]:mb-0 data-[vaul-drawer-direction=top]:max-h-[92dvh]">
        {asGuest ? (
          <>
            <DrawerHeader className="items-start px-5 pt-5 !text-left">
              <DrawerTitle className="display text-title">{asGuest.name} is a student in the class.</DrawerTitle>
              <DrawerDescription className="text-body text-ink-soft">
                A student&rsquo;s $1,000,000 opens only from their own link. If that is you, ask Kendyl for your link. Otherwise carry on as a guest, with $500,000 for each round.
              </DrawerDescription>
            </DrawerHeader>
            <div className="space-y-2.5 px-5 pb-8">
              <Button data-testid="as-guest" onClick={() => identify(asGuest.token)} className="h-13 w-full rounded-control bg-cta text-lead font-semibold text-cta-ink hover:bg-cta-press">Carry on as a guest</Button>
              <button onClick={() => { setAsGuest(null); setName('') }} className="h-11 w-full text-small text-ink-muted underline underline-offset-4">Type a different name</button>
            </div>
          </>
        ) : (
          <>
            <DrawerHeader className="items-start px-5 pt-5 !text-left">
              <DrawerTitle className="display text-title">Get your builder credits</DrawerTitle>
            </DrawerHeader>
            <div className="px-5 pb-6">
              {!linkOnly && (
                <div role="tablist" className="flex rounded-pill border border-line-strong bg-bg p-1">
                  {([['guest', 'Mentor or guest'], ['student', 'Student']] as const).map(([id, label]) => (
                    <button key={id} role="tab" aria-selected={mode === id} onClick={() => { setMode(id); setError(null) }}
                      className={cn('flex-1 rounded-pill py-2 text-small font-medium', mode === id ? 'bg-ink text-bg' : 'text-ink-muted')}>{label}</button>
                  ))}
                </div>
              )}

              {mode === 'guest' ? (
                <form onSubmit={join} className={cn('space-y-3', linkOnly ? 'mt-1' : 'mt-4')}>
                  <label htmlFor="who-name" className="block text-small text-ink-muted">Your full name</label>
                  <Input id="who-name" value={name} onChange={(e) => { setName(e.target.value); setError(null) }} autoComplete="name" autoCapitalize="words" enterKeyHint="go"
                    className="h-13 rounded-control border-line-strong bg-bg px-4 text-lead" />
                  <Button type="submit" data-testid="join" disabled={busy || name.trim().length < 2} className="h-13 w-full rounded-control bg-cta text-lead font-semibold text-cta-ink hover:bg-cta-press">
                    {busy ? 'Setting up' : 'Get my builder credits'}
                  </Button>
                  <p className="text-small text-ink-muted">You get $1,000,000 in builder credits: $500,000 for each round.</p>
                  <p className="text-small text-ink-soft" data-testid="own-link">{linkOnly ? 'Student or judge? Open your own link instead. Lost it? Ask Kendyl.' : 'Judge? Open the personal link Kendyl sent you instead.'}</p>
                  <button type="button" onClick={() => askWho(false)} data-testid="just-looking" className="h-11 w-full text-small text-ink-muted underline underline-offset-4">Just looking for now</button>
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
                    {!people && !error && <li className="py-6 text-small text-ink-muted">Loading the class list</li>}
                  </ul>
                </div>
              )}
              {error && <p role="alert" className="mt-3 text-small text-bad">{error}</p>}
              <DrawerDescription className="mt-3 text-small text-ink-muted">Builder credits are the voting dollars you invest today. Your name goes with them and with your reasons: builders see who backed them.</DrawerDescription>
            </div>
          </>
        )}
      </DrawerContent>
    </Drawer>
  )
}
