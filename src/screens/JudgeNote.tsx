import { useEffect, useState } from 'react'
import { useStore } from '@/app/store'

/** Judges only: a note to the builder in the judge's own name. Optional, saved when they tap. */
export function JudgeNote({ n }: { n: number }) {
  const { account, note } = useStore()
  const saved = account?.notes.find((x) => x.venture === n)?.body ?? ''
  const [body, setBody] = useState(saved)
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [message, setMessage] = useState('')
  // a new venture starts from its saved note; a note that arrives late fills an untouched box; saving keeps its "Saved."
  useEffect(() => { setBody(saved); setState('idle') }, [n]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setBody((b) => (b === '' ? saved : b)) }, [saved])
  if (account?.person.role !== 'judge') return null

  async function save() {
    setState('saving')
    const r = await note(n, body)
    if (r.ok) setState('saved'); else { setState('error'); setMessage(r.message) }
  }
  return (
    <section className="mt-9 rounded-card border border-line-strong bg-surface p-4">
      <label htmlFor="judge-note" className="block text-lead font-semibold text-ink">A note for the builder</label>
      <p className="mt-1 text-small text-ink-muted">Only if you feel like it. It reaches them with your name, after today.</p>
      <textarea id="judge-note" value={body} onChange={(e) => { setBody(e.target.value); setState('idle') }} rows={3} maxLength={2000}
        placeholder="What you would tell them"
        className="mt-3 w-full resize-none rounded-field border border-line-strong bg-bg p-3.5 text-body text-ink placeholder:text-ink-muted" data-testid="judge-note" />
      <div className="mt-2 flex items-center justify-between gap-3">
        <p className="text-small text-ink-muted" aria-live="polite">{state === 'saved' ? 'Saved.' : state === 'error' ? message : body.trim() !== saved.trim() ? 'Not saved yet.' : ''}</p>
        <button onClick={save} disabled={state === 'saving' || body.trim() === saved.trim()} className="h-10 rounded-pill bg-ink px-4 text-small font-semibold text-bg disabled:opacity-35" data-testid="save-note">
          {state === 'saving' ? 'Saving' : 'Save note'}
        </button>
      </div>
    </section>
  )
}
