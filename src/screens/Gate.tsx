import { ArrowRight } from 'lucide-react'
import { useEffect, useState, type CSSProperties, type FormEvent } from 'react'
import { Mark } from '@/components/bits'
import { useStore } from '@/app/store'
import { EVENT_DATE } from '@/lib/config'
import { usd } from '@/lib/format'

// The first screen: the gold of the money moment, wall to wall. One thing to read (what you get), one thing to do
// (the password). It asks for a password and nothing else; a code scanned in the room never passes through here.
const STAKE = 1_000_000
const MARK_ON_GOLD = { '--brand': 'var(--pad-ink)', '--ink': 'var(--pad-ink)', '--money': 'var(--pad-ink)', '--bg': 'var(--pad-bg)' } as CSSProperties

/** The stake counts up once, as the screen opens. */
function useCountUp(target: number, ms = 900) {
  const [shown, setShown] = useState(() => (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? target : 0))
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const t0 = performance.now()
    let raf = 0
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / ms)
      setShown(Math.round((target * (1 - Math.pow(1 - k, 4))) / 1000) * 1000)
      if (k < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [target, ms])
  return shown
}

export function Gate() {
  const { unlock, badLink } = useStore()
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const stake = useCountUp(STAKE)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!value.trim() || busy) return
    setBusy(true); setError(null)
    const fail = await unlock(value)
    setBusy(false)
    if (fail) setError(fail.code === 'no_entry' ? 'That is not the password. Check it and try again.' : fail.message)
  }

  return (
    <main className="pad fixed inset-0 overflow-y-auto bg-pad-bg text-pad-ink" data-testid="gate">
      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-6 pb-[max(env(safe-area-inset-bottom),28px)] pt-[max(env(safe-area-inset-top),22px)]">
        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-2.5 text-small font-semibold tracking-tight" style={MARK_ON_GOLD}><Mark className="size-7" />Building AI Ventures</span>
          <span className="rounded-pill border-[1.5px] border-pad-ink px-3 py-1 text-micro font-semibold">{EVENT_DATE}</span>
        </div>

        <div className="flex flex-1 flex-col justify-center py-8">
          <h1 className="display text-[clamp(4.4rem,25vw,7rem)] leading-[0.86]">Demo<br />Day</h1>
          <p className="num mt-8 text-[clamp(2.3rem,12.4vw,3.4rem)] leading-none" style={{ fontWeight: 'var(--weight-amount)' }} aria-label={usd(STAKE)}>{usd(stake)}</p>
          <p className="mt-2.5 max-w-[22ch] text-lead leading-snug text-pad-muted">is yours to back the ventures you would fund.</p>
        </div>

        {badLink && (
          <p role="alert" data-testid="bad-link" className="mb-4 rounded-field border-[1.5px] border-pad-ink p-4 text-body font-medium">
            That personal link did not open. Ask Kendyl for your link, or type the password.
          </p>
        )}
        <form onSubmit={submit} noValidate>
          <label htmlFor="pw" className="block text-small font-semibold">Password</label>
          <div className="mt-2 flex gap-2.5">
            <input
              id="pw" type="password" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="go"
              value={value} onChange={(e) => { setValue(e.target.value); setError(null) }}
              aria-invalid={!!error} aria-describedby={error ? 'pw-error' : undefined}
              className="h-14 min-w-0 flex-1 rounded-control border-[1.5px] border-pad-line bg-pad-field px-5 text-lead text-pad-ink focus-visible:border-[var(--pad-focus)] focus-visible:outline-none"
            />
            <button type="submit" disabled={busy || !value.trim()} aria-label="Open the guide"
              className="flex size-14 shrink-0 items-center justify-center rounded-full bg-pad-cta text-pad-cta-ink transition-colors active:bg-pad-cta-press disabled:bg-pad-cta-off disabled:text-pad-cta-off-ink">
              <ArrowRight className={busy ? 'size-6 animate-pulse' : 'size-6'} strokeWidth={2.6} aria-hidden="true" />
            </button>
          </div>
          <p id="pw-error" role={error ? 'alert' : undefined} className="mt-2 min-h-5 text-small font-semibold text-pad-error">{error}</p>
        </form>
        <p className="mt-3 border-t-[1.5px] border-pad-line pt-4 text-small font-medium">Scan any table card and you are in.</p>
      </div>
    </main>
  )
}
