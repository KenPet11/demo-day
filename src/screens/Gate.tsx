import { useState, type FormEvent } from 'react'
import { Mark } from '@/components/bits'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useStore } from '@/app/store'
import { EVENT_DATE } from '@/lib/config'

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
    if (fail) setError(fail.code === 'no_entry' ? "That doesn't open Demo Day. Check it and try again." : fail.message)
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-between px-6 pb-8 pt-[18vh]">
      <div>
        <Mark className="size-12" />
        <h1 className="display mt-7 text-hero">Demo Day</h1>
        <p className="mt-3 max-w-[30ch] text-lead text-ink-soft">
          Building AI Ventures at Harvard Business School. {EVENT_DATE}.
        </p>
        {badLink && (
          <p role="alert" data-testid="bad-link" className="mt-8 rounded-card border border-line-strong bg-surface p-4 text-body text-ink">
            That personal link did not open: ask Kendyl for your link, or come in as a guest with the room code on the door sign.
          </p>
        )}
        <form onSubmit={submit} className={badLink ? 'mt-6 space-y-3' : 'mt-10 space-y-3'} noValidate>
          <label htmlFor="pw" className="block text-small text-ink-muted">Password or room code</label>
          <Input
            id="pw" type="password" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="go"
            value={value} onChange={(e) => { setValue(e.target.value); setError(null) }}
            aria-invalid={!!error} aria-describedby={error ? 'pw-error' : undefined}
            className="h-13 rounded-control border-line-strong bg-surface px-4 text-lead"
          />
          {error && <p id="pw-error" role="alert" className="text-small text-bad">{error}</p>}
          <Button type="submit" disabled={busy || !value.trim()} className="h-13 w-full rounded-control bg-cta text-lead font-semibold text-cta-ink hover:bg-cta-press">
            {busy ? 'Opening' : 'Open the guide'}
          </Button>
        </form>
      </div>
      <p className="mt-10 text-small text-ink-muted">In the room? Scan any table card and you are in.</p>
    </main>
  )
}
