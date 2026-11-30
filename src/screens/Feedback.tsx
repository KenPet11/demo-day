import { useEffect, useState } from 'react'
import { useStore } from '@/app/store'
import type { Venture } from '@/lib/api'
import { wordCount } from '@/lib/format'

// A venture whose builder audits the course takes feedback, not money. Where every other profile has the
// money bar and the pad, this one has a short box: anyone can leave the builder a few words, in their own name.
const firstName = (v: Venture) => (v.builder ?? '').trim().split(/\s+/)[0] || 'The builder'

/** The bar under the profile, in the place of "Back this venture". */
export function FeedbackBar({ venture }: { venture: Venture }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-bg">
      <div className="safe-bottom mx-auto flex w-full max-w-2xl items-center gap-3 px-4 pt-3">
        <p className="flex-1 text-small text-ink-soft">{venture.name} takes feedback, not money.</p>
        <button onClick={() => { const box = document.getElementById('feedback'); box?.scrollIntoView({ behavior: 'smooth', block: 'center' }); box?.focus({ preventScroll: true }) }}
          className="h-13 rounded-control bg-cta px-6 text-lead font-semibold text-cta-ink active:bg-cta-press" data-testid="leave-feedback">Leave feedback</button>
      </div>
    </div>
  )
}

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
    if (!token) { askWho(true); return }
    setState('saving')
    const r = await note(n, body)
    if (r.ok) setState('saved'); else { setState('error'); setMessage(r.message) }
  }
  return (
    <section className="mt-9 rounded-card border border-line-strong bg-surface p-4" data-testid="feedback-box">
      <p className="text-lead font-semibold leading-snug text-ink">{first} is auditing the course, so {venture.name} takes feedback, not money.</p>
      {mine ? (
        <p className="mt-2 text-small text-ink-muted">This one is yours or your partner’s.</p>
      ) : (
        <>
          <label htmlFor="feedback" className="mt-3 block text-small text-ink-muted">Tell {first} what you saw. It arrives with your name, after today.</label>
          <textarea id="feedback" value={body} onChange={(e) => { setBody(e.target.value); setState('idle') }} rows={3} maxLength={2000}
            placeholder="What worked, and what you would change"
            className="mt-3 w-full resize-none rounded-field border border-line-strong bg-bg p-3.5 text-body text-ink placeholder:text-ink-muted" data-testid="feedback" />
          <div className="mt-2 flex items-center justify-between gap-3">
            <p className="text-small text-ink-muted" aria-live="polite" data-testid="feedback-state">
              {state === 'saved' ? `Sent to ${first}.` : state === 'error' ? message : body.trim() && words < 3 ? 'Three words or more.' : changed && saved ? 'Not sent yet.' : ''}
            </p>
            <button onClick={send} disabled={state === 'saving' || !changed || (body.trim() !== '' && words < 3)} className="h-10 shrink-0 rounded-pill bg-ink px-4 text-small font-semibold text-bg disabled:opacity-35" data-testid="send-feedback">
              {state === 'saving' ? 'Sending' : saved && body.trim() === '' ? 'Take it back' : 'Send feedback'}
            </button>
          </div>
        </>
      )}
    </section>
  )
}
