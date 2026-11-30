import { useEffect, useState } from 'react'
import { useStore } from '@/app/store'
import type { Venture } from '@/lib/api'
import { wordCount } from '@/lib/format'

// A venture whose builder audits the course takes feedback, not money. Where every other profile has the money
// bar and the pad, this one has a box: anyone can leave the builder a few words, in their own name. One box, one
// button: the ask comes first, the reason second.
const firstName = (v: Venture) => (v.builder ?? '').trim().split(/\s+/)[0] || 'The builder'

export function Feedback({ venture }: { venture: Venture }) {
  const { account, token, note, askWho } = useStore()
  const n = venture.n
  const first = firstName(venture)
  const saved = account?.notes.find((x) => x.venture === n)?.body ?? ''
  const [body, setBody] = useState(saved)
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [message, setMessage] = useState('')
  useEffect(() => { setBody(saved); setState('idle') }, [n]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setBody((b) => (b === '' ? saved : b)) }, [saved])
  const mine = account?.blocked.includes(n) ?? false
  const words = wordCount(body)
  const changed = body.trim() !== saved.trim()

  async function send() {
    if (!token) { askWho(true); return }   // the name first: feedback is never anonymous
    setState('saving')
    const r = await note(n, body)
    if (r.ok) setState('saved'); else { setState('error'); setMessage(r.message) }
  }
  return (
    <section className="mt-9 rounded-card border border-line-strong bg-surface p-4" data-testid="feedback-box">
      <label htmlFor="feedback" className="block text-lead font-semibold leading-snug text-ink">Tell {first} what you saw.</label>
      <p className="mt-1.5 text-small text-ink-muted">{first} is auditing the course, so {venture.name} takes feedback, not money.{mine ? '' : ' Yours arrives with your name, after today.'}</p>
      {mine ? (
        <p className="mt-2 text-small text-ink-muted">This one is yours or your partner’s.</p>
      ) : (
        <>
          <textarea id="feedback" value={body} onChange={(e) => { setBody(e.target.value); setState('idle') }} rows={3} maxLength={2000}
            placeholder="What worked, and what you would change"
            className="mt-3 w-full resize-none rounded-field border border-line-strong bg-bg p-3.5 text-body text-ink placeholder:text-ink-muted" data-testid="feedback" />
          <div className="mt-2 flex items-center justify-between gap-3">
            <p className="text-small text-ink-muted" aria-live="polite" data-testid="feedback-state">
              {state === 'saved' ? `Sent to ${first}.` : state === 'error' ? message : body.trim() && words < 3 ? 'Three words or more.' : !token && body.trim() ? 'We ask your name when you send.' : changed && saved ? 'Not sent yet.' : ''}
            </p>
            <button onClick={send} disabled={state === 'saving' || !changed || (body.trim() !== '' && words < 3)} data-testid="send-feedback"
              className="h-12 shrink-0 rounded-control bg-cta px-5 text-body font-semibold text-cta-ink active:bg-cta-press disabled:opacity-40">
              {state === 'saving' ? 'Sending' : saved && body.trim() === '' ? 'Take it back' : 'Send feedback'}
            </button>
          </div>
        </>
      )}
    </section>
  )
}
