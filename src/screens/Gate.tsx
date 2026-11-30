import { ArrowRight } from 'lucide-react'
import { useState, type CSSProperties, type FormEvent } from 'react'
import { Mark } from '@/components/bits'
import { useStore } from '@/app/store'
import { EVENT_DATE } from '@/lib/config'

// The first screen: the gold of the app's big moments, wall to wall. One thing to read (the class's own words, the
// ones on its shirt) and one thing to do (the password). It asks for a password and nothing else, and it promises
// no money: the money in this app is play money, and the first screen is no place to sound like an offer
// (her word, 2026-11-30).
const MARK_ON_GOLD = { '--brand': 'var(--pad-ink)', '--ink': 'var(--pad-ink)', '--money': 'var(--pad-ink)', '--bg': 'var(--pad-bg)' } as CSSProperties

export function Gate() {
  const { unlock, badLink } = useStore()
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!value.trim() || busy) return
    setBusy(true); setError(null)
    const fail = await unlock(value)
    setBusy(false)
    if (fail) setError(fail.code === 'no_entry' ? 'That is not the password.' : fail.message)
  }

  return (
    <main className="pad fixed inset-0 overflow-y-auto bg-pad-bg text-pad-ink" data-testid="gate">
      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-6 pb-[max(env(safe-area-inset-bottom),28px)] pt-[max(env(safe-area-inset-top),22px)] lg:max-w-5xl lg:px-12 lg:pb-12 lg:pt-10">
        <div className="flex items-center justify-between gap-3 text-small font-semibold tracking-tight lg:text-lead">
          <span className="flex items-center gap-2.5" style={MARK_ON_GOLD}><Mark className="size-7 lg:size-9" />Building AI Ventures</span>
          <span>{EVENT_DATE}</span>
        </div>

        <div className="flex flex-1 flex-col justify-center py-8">
          <h1 className="display land-rise text-[clamp(4.4rem,25vw,7rem)] leading-[0.86] lg:text-[clamp(7rem,13vw,10.5rem)]">Demo<br className="lg:hidden" /> Day</h1>
          {/* the back of the class shirt, word for word */}
          <p className="mt-8 text-[clamp(1.7rem,8.6vw,2.4rem)] font-extrabold uppercase leading-none tracking-[-0.01em] lg:mt-10 lg:text-[3.6rem]">Learning Machine</p>
          <p className="mt-3 text-small font-semibold uppercase tracking-[0.14em] text-pad-muted lg:text-lead">The first run · HBS Fall 26</p>
        </div>

        {badLink && (
          <p role="alert" data-testid="bad-link" className="mb-4 rounded-field border-[1.5px] border-pad-ink p-4 text-body font-medium lg:max-w-xl">
            That personal link did not open. Ask Kendyl for your link, or type the password.
          </p>
        )}
        <form onSubmit={submit} noValidate className="lg:max-w-xl">
          <label htmlFor="pw" className="block text-small font-semibold lg:text-lead">Password</label>
          <div className="mt-2 flex gap-2.5">
            <input
              id="pw" type="password" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="go"
              value={value} onChange={(e) => { setValue(e.target.value); setError(null) }}
              aria-invalid={!!error} aria-describedby={error ? 'pw-error' : undefined}
              className="h-14 min-w-0 flex-1 rounded-control border-[1.5px] border-pad-ink bg-pad-field px-5 text-lead text-pad-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pad-focus)] lg:h-16"
            />
            {/* lit the moment a character is typed, and it stays lit while the password is checked */}
            <button type="submit" disabled={!value.trim()} aria-label="Open the guide"
              className="flex size-14 shrink-0 items-center justify-center rounded-full bg-pad-cta text-pad-cta-ink active:bg-pad-cta-press disabled:bg-pad-cta-off disabled:text-pad-cta-off-ink lg:size-16">
              <ArrowRight className={busy ? 'size-6 animate-pulse' : 'size-6'} strokeWidth={2.6} aria-hidden="true" />
            </button>
          </div>
          <p id="pw-error" role={error ? 'alert' : undefined} className="mt-2 min-h-5 text-small font-semibold text-pad-error lg:text-body">{error}</p>
        </form>
        <p className="mt-3 border-t-[1.5px] border-pad-line pt-4 text-small font-medium lg:max-w-xl lg:text-body">Scan any table card and you are in.</p>
      </div>
    </main>
  )
}
