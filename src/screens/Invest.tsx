import { Check, Delete, Pencil, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '@/app/store'
import { Face, useNow } from '@/components/bits'
import { useLiveRound } from '@/components/TopBar'
import type { Venture } from '@/lib/api'
import { clock, roundWord, usd, usdShort, wordCount } from '@/lib/format'
import { go } from '@/lib/router'
import { judgeAmount, limits, quickAmounts, standing } from '@/lib/rules'
import { session } from '@/lib/session'
import { cn } from '@/lib/utils'

/** Counts from one number to another, once, when the money moves. */
function useCount(target: number, ms = 700) {
  const [shown, setShown] = useState(target)
  const from = useRef(target)
  useEffect(() => {
    const start = from.current
    if (start === target || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { from.current = target; setShown(target); return }
    const t0 = performance.now()
    let raf = 0
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / ms)
      const eased = 1 - Math.pow(1 - k, 3)
      setShown(Math.round(start + (target - start) * eased))
      if (k < 1) raf = requestAnimationFrame(step); else from.current = target
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [target, ms])
  return shown
}

/** The bar pinned under a profile. While money can be placed, the page's own button at the top is the way in, and this
 *  bar stays out of sight until that button has scrolled away (quiet). When money cannot be placed, it says why. */
export function InvestBar({ venture, quiet = false }: { venture: Venture; quiet?: boolean }) {
  const { account, token, askWho, guide } = useStore()
  const { rounds, now } = useLiveRound()
  const anyPitching = guide?.ventures.some((v) => v.pitching) ?? false
  const state = standing(account, venture, now, rounds)
  const mine = account?.investments.find((b) => b.venture === venture.n)
  const r = roundWord(account?.person.role === 'judge' ? 3 : venture.round)
  const other = roundWord(venture.round === 1 ? 2 : 1)
  const canAct = state === 'open' || state === 'unknown'
  const line: Record<typeof state, string> = {
    open: mine ? `You backed it with ${usd(mine.amount)}.` : '',
    unknown: '',
    not_open: account?.person.role === 'judge' ? 'Your share opens with the pitches.' : `Investing opens when round ${r} starts.`,
    locked: mine ? `Locked in: ${usd(mine.amount)} from you.` : `Round ${r} is locked.`,
    yours: 'This one is yours or your partner’s. Your money goes to the others.',
    no_money: `You demo in this round. Your money is for round ${other}.`,
    // until the pitchers are named there is no list to be off of
    not_pitching: anyPitching ? 'This one is not pitching. Your share is for the ventures that pitch.' : 'Your share opens with the pitches.',
  }
  if (quiet && canAct) return null
  return (
    <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-bg">
      <div className="safe-bottom mx-auto flex w-full max-w-2xl items-center gap-3 px-4 pt-3">
        {line[state] && <p className={cn('flex-1 text-small', mine ? 'text-ink-soft' : 'text-ink-muted')}>{line[state]}</p>}
        {canAct && (
          <button
            onClick={() => (token ? go(`invest/${venture.n}`) : askWho(true, `invest/${venture.n}`))}
            className={cn('h-13 rounded-control bg-cta px-6 text-lead font-semibold text-cta-ink active:bg-cta-press', !line[state] && 'flex-1')}
            data-testid="back-it-bar"
          >
            {mine ? 'Change' : 'Back this venture $$$'}
          </button>
        )}
      </div>
    </div>
  )
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '000', '0', 'del'] as const
const FIELD = 'w-full rounded-field border-[1.5px] border-pad-line bg-pad-field text-pad-ink placeholder:text-pad-muted focus-visible:border-[var(--pad-focus)] focus-visible:outline-none'
const CTA = 'h-14 w-full rounded-control bg-pad-cta text-lead font-semibold text-pad-cta-ink transition-colors active:bg-pad-cta-press disabled:bg-pad-cta-off disabled:text-pad-cta-off-ink'

export function InvestScreen({ n }: { n: number }) {
  const { guide, account, invest, refresh } = useStore()
  const venture = guide?.ventures.find((v) => v.n === n)
  const now = useNow()
  const draft = useMemo(() => session.draft(n), [n])
  const existing = account?.investments.find((b) => b.venture === n)
  const [amount, setAmount] = useState<number>(draft.amount ?? existing?.amount ?? 0)
  const [reason, setReason] = useState<string>(draft.reason ?? existing?.reason ?? '')
  const [followup, setFollowup] = useState<boolean>(draft.followup ?? existing?.followup ?? false)
  const [contact, setContact] = useState<string>(draft.contact ?? existing?.contact ?? '')
  const [step, setStep] = useState<'amount' | 'reason' | 'done'>('amount')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [placed, setPlaced] = useState<{ amount: number; after: number; count: number } | null>(null)
  const whyRef = useRef<HTMLTextAreaElement>(null)
  // a venture that takes feedback, not money, has no pad: back to its page, where the feedback box is
  const noMoney = !!venture?.feedback_only
  useEffect(() => { if (noMoney) go(`venture/${n}`, true) }, [noMoney, n])

  useEffect(() => { if (step !== 'done') session.setDraft(n, { amount, reason, followup, contact }) }, [n, amount, reason, followup, contact, step])
  useEffect(() => { if (step === 'reason') whyRef.current?.focus() }, [step])
  useEffect(() => { window.scrollTo(0, 0) }, [step])

  const L = useMemo(() => (account && venture ? limits(account, venture) : null), [account, venture])
  const leftShown = useCount(placed ? placed.after : L?.left ?? 0)

  if (noMoney) return null
  if (!venture || !account || !L) {
    return (
      <div className="pad fixed inset-0 z-40 bg-pad-bg px-5 pt-16 text-pad-ink">
        <p className="text-pad-muted">Opening your account</p>
        <button onClick={() => go(`venture/${n}`)} className="mt-4 underline underline-offset-4">Back to the venture</button>
      </div>
    )
  }
  const state = standing(account, venture, now, account.rounds)
  const round = account.rounds.find((r) => r.round === L.round)
  const msLeft = round?.closes_at ? Date.parse(round.closes_at) - now : null
  const verdict = judgeAmount(amount, L)
  const wrong = amount > 0 && !verdict.ok
  const words = wordCount(reason)
  const needContact = followup && !contact.trim() && !account.person.has_email
  const canSend = verdict.ok && words >= 3 && !needContact && !busy && state === 'open'
  const close = () => go(`venture/${n}`)
  const quick = quickAmounts(L)

  function press(k: (typeof KEYS)[number]) {
    setError(null)
    try { navigator.vibrate?.(6) } catch { /* no haptics */ }
    setAmount((a) => {
      if (k === 'del') return Math.floor(a / 10)
      const next = Number(String(a === 0 ? '' : a) + k)
      return next > 20_000_000 ? a : next
    })
  }

  async function send(value: number) {
    setBusy(true); setError(null)
    const r = await invest(n, value, reason, followup, followup ? contact.trim() || null : null)
    setBusy(false)
    if (!r.ok) {
      setError(r.code === 'locked' ? 'The round locked before this went through. Your bet did not go in.' : r.message)
      if (['over', 'cap_half', 'cap_quarter', 'amount'].includes(r.code)) setStep('amount')
      if (r.code === 'locked' || r.code === 'not_open') void refresh()   // the clock and the button catch up with the lock at once
      return
    }
    session.setDraft(n, null)
    setPlaced({ amount: value, after: r.rounds.find((x) => x.round === L!.round)?.left ?? 0, count: r.investments.filter((b) => b.round === L!.round).length })
    setStep('done')
  }

  const dot = <span className="inline-block size-[7px] rounded-full bg-pad-dot" aria-hidden="true" />
  const header = (
    <div className="flex items-center justify-between">
      <button onClick={step === 'reason' ? () => setStep('amount') : close} aria-label={step === 'reason' ? 'Back to the amount' : 'Close'} className="-ml-2 flex size-11 items-center justify-center rounded-full text-pad-ink active:bg-pad-key-press">
        <X className="size-6" aria-hidden="true" />
      </button>
      {state === 'open' && msLeft !== null ? (
        <p className="flex items-center gap-2 text-small text-pad-muted">{dot}<span>Round {roundWord(L.round)}</span><span className="num font-semibold text-pad-ink">{clock(msLeft)}</span></p>
      ) : state === 'open' ? (
        <p className="flex items-center gap-2 text-small text-pad-muted">{dot}The pitches</p>
      ) : (
        <p className="text-small text-pad-muted">{state === 'locked' ? 'Locked' : L.judge ? 'The pitches' : `Round ${roundWord(L.round)}`}</p>
      )}
    </div>
  )
  const who = (
    <div className="mt-3 flex items-center gap-3">
      <Face src={venture.photo} name={venture.builder} className="size-11 text-small" />
      <div className="min-w-0">
        <p className="truncate text-lead font-semibold tracking-tight text-pad-ink">{venture.name}</p>
        <p className="truncate text-small text-pad-muted">{venture.builder}</p>
      </div>
    </div>
  )
  // What this person holds in this round, and the rule in their own numbers. Every figure is the database's (the
  // account it sent), never a number typed here: a guest's round is not a student's, and a judge's share has no cap.
  const purse = round && round.money > 0 ? (
    <div className="mt-3 border-y-[1.5px] border-pad-line py-2.5 text-small" data-testid="purse">
      <p className="flex items-baseline justify-between gap-3">
        <span className="text-pad-muted">{L.judge ? 'Your share, for the pitches' : `Your round ${roundWord(L.round)}`}</span>
        <span className="num text-pad-muted"><span className="font-semibold text-pad-ink">{usd(L.left)}</span> left of {usdShort(round.money)}</span>
      </p>
      <p className="mt-1 text-pad-muted" data-testid="purse-rule">
        {L.judge ? 'Any amount, on any venture that pitches'
          : L.bigElsewhere ? `Your one big bet is placed, so up to ${usdShort(round.other_cap)} on this one`
          : `Up to ${usdShort(round.top_cap)} on one venture, ${usdShort(round.other_cap)} on each of the others`}
      </p>
    </div>
  ) : null

  return (
    <div className="pad fixed inset-0 z-40 overflow-y-auto bg-pad-bg text-pad-ink" data-testid="invest" data-step={step}>
      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 pb-[max(env(safe-area-inset-bottom),24px)] pt-3">
        {step !== 'done' && header}
        {step !== 'done' && who}
        {step !== 'done' && purse}

        {step === 'amount' && (
          <>
            <div className="flex flex-1 flex-col items-center justify-center py-4 text-center [container-type:inline-size]">
              <p className={cn('num whitespace-nowrap leading-none', wrong ? 'text-pad-error' : 'text-amount-ink')} aria-live="polite" data-testid="amount"
                style={{ fontWeight: 'var(--weight-amount)', fontSize: `min(var(--fs-amount), ${(148 / usd(amount).length).toFixed(1)}cqw)` }}>{usd(amount)}</p>
              <p className={cn('mt-3 min-h-5 text-body', wrong ? 'font-semibold text-pad-error' : 'text-pad-muted')} role={wrong ? 'alert' : undefined} data-testid="amount-line">{verdict.text}</p>
            </div>
            {error && <p role="alert" className="mb-3 text-center text-small font-semibold text-pad-error">{error}</p>}
            {L.max > 0 && (
              <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${quick.length + 1}, minmax(0, 1fr))` }}>
                {quick.map((a) => (
                  <button key={a} onClick={() => { setAmount(a); setError(null) }} className="num h-11 rounded-pill border border-chip-line bg-chip text-small font-semibold text-chip-ink">{usdShort(a)}</button>
                ))}
                <button onClick={() => { setAmount(L.max); setError(null) }} className="h-11 whitespace-nowrap rounded-pill border border-chip-line bg-chip text-small font-semibold text-chip-ink" aria-label={`Max, ${usd(L.max)}`}>Max</button>
              </div>
            )}
            <div className={cn('mt-2 grid grid-cols-3', state !== 'open' && 'opacity-45')} aria-label="Amount keypad">
              {KEYS.map((k) => (
                <button key={k} onClick={() => press(k)} aria-label={k === 'del' ? 'Delete a digit' : k}
                  className="num flex h-[3.4rem] items-center justify-center rounded-control bg-pad-key text-[1.7rem] text-pad-ink transition-colors active:bg-pad-key-press" style={{ fontWeight: 'var(--weight-key)' }}>
                  {k === 'del' ? <Delete className="size-6" aria-hidden="true" /> : k}
                </button>
              ))}
            </div>
            <button disabled={!verdict.ok || state !== 'open'} onClick={() => setStep('reason')} className={cn(CTA, 'mt-2')} data-testid="next">
              {state !== 'open' ? (state === 'locked' ? 'This round is locked' : L.judge ? 'Opens when the pitches start' : `Opens when round ${roundWord(L.round)} starts`) : 'Next: say why'}
            </button>
            {existing && state === 'open' && (
              <button disabled={busy} onClick={() => send(0)} className="mt-2 h-11 w-full text-small text-pad-muted underline underline-offset-4">Take back my {usd(existing.amount)}</button>
            )}
          </>
        )}

        {step === 'reason' && (
          <>
            <div className="mt-7 flex items-center gap-3">
              <span className="num text-[2.6rem] leading-none text-amount-ink" style={{ fontWeight: 'var(--weight-amount)' }}>{usd(amount)}</span>
              <button onClick={() => setStep('amount')} className="flex h-9 items-center gap-1.5 rounded-pill border border-pad-line px-3 text-small font-medium text-pad-ink"><Pencil className="size-3.5" aria-hidden="true" />Edit</button>
            </div>
            <label htmlFor="why" className="mt-7 block text-lead font-semibold text-pad-ink">Why this one?</label>
            <p className="mt-1 text-small text-pad-muted">The builder reads it with your name on it. Type it, or tap the mic on your keyboard and say it.</p>
            <textarea id="why" ref={whyRef} value={reason} onChange={(e) => { setReason(e.target.value); setError(null) }} rows={3} maxLength={600}
              placeholder="What convinced you" enterKeyHint="done" className={cn(FIELD, 'mt-3 resize-none p-4 text-lead leading-snug')} data-testid="why" />
            <p className="mt-1.5 min-h-5 text-small text-pad-muted" aria-live="polite">{words >= 3 ? '' : words === 0 ? 'Three words or more' : `${3 - words} more word${3 - words === 1 ? '' : 's'}`}</p>

            <button type="button" role="switch" aria-checked={followup} onClick={() => setFollowup((f) => !f)} className="mt-4 flex w-full items-center justify-between gap-4 text-left" data-testid="followup">
              <span>
                <span className="block text-body font-medium text-pad-ink">Follow up with this builder</span>
                <span className="block text-small text-pad-muted">To connect after today: funding, hiring, an introduction, etc.</span>
              </span>
              <span className={cn('relative h-7 w-12 shrink-0 rounded-pill border-[1.5px] border-pad-ink transition-colors', followup ? 'bg-pad-ink' : 'bg-transparent')} aria-hidden="true">
                <span className={cn('absolute top-[3px] size-[19px] rounded-full transition-all', followup ? 'left-[23px] bg-pad-bg' : 'left-[3px] bg-pad-ink')} />
              </span>
            </button>
            {followup && (
              <input value={contact} onChange={(e) => setContact(e.target.value)} inputMode="email" autoComplete="email" autoCapitalize="none"
                placeholder={account.person.has_email ? 'Email or phone (we have your HBS email)' : 'Email or phone'} aria-label="Email or phone"
                className={cn(FIELD, 'mt-3 h-12 px-4 text-body')} data-testid="contact" />
            )}
            <div className="min-h-4 flex-1" />
            {(error || state === 'locked') && (
              <p role="alert" className="mb-3 text-small font-semibold text-pad-error" data-testid="send-error">
                {error ?? `${L.round === 3 ? 'The pitches' : `Round ${roundWord(L.round)}`} locked before this was sent. It did not go in.`}
              </p>
            )}
            <button disabled={!canSend} onClick={() => send(amount)} className={CTA} data-testid="send">
              {busy ? 'Placing it' : `Back ${(venture.name ?? '').length <= 18 ? venture.name : 'it'} with ${usdShort(amount)}`}
            </button>
            <p className="mt-2.5 text-center text-small text-pad-muted" data-testid="saved-note">Saved the moment you send it, and yours to change until the round locks</p>
          </>
        )}

        {step === 'done' && placed && (
          <div className="flex flex-1 flex-col justify-between pt-6">
            <div className="flex flex-1 flex-col items-center justify-center text-center [container-type:inline-size]">
              <span className="relative">
                <Face src={venture.photo} name={venture.builder} className="size-24 text-title" />
                <span className="land-pop absolute -bottom-1 -right-1 flex size-9 items-center justify-center rounded-full bg-pad-cta text-pad-cta-ink ring-4 ring-pad-bg"><Check className="size-5" strokeWidth={3.5} aria-hidden="true" /></span>
              </span>
              {placed.amount > 0 ? (
                <h1 className="land-rise mt-7" data-testid="done-title">
                  <span className="num block whitespace-nowrap leading-none text-amount-ink" style={{ fontWeight: 'var(--weight-amount)', fontSize: `min(var(--fs-amount), ${(148 / usd(placed.amount).length).toFixed(1)}cqw)` }}>{usd(placed.amount)}</span>
                  <span className="mt-3 block text-title font-semibold tracking-tight text-pad-ink">into {venture.name}</span>
                </h1>
              ) : (
                <h1 className="display mt-7 text-title text-pad-ink" data-testid="done-title">Your money is back from {venture.name}.</h1>
              )}
              {placed.amount > 0 && reason.trim() && <p className="mt-4 max-w-[30ch] text-body text-pad-muted [text-wrap:balance]">“{reason.trim()}”</p>}
              <p className="mt-4 text-small font-semibold text-pad-ink" data-testid="saved">{placed.amount > 0 ? 'Saved. Close the app and it is still here' : 'Saved'}</p>
              <p className="mt-3 text-lead text-pad-muted">
                {placed.count > 0 && !L.judge ? (placed.count < 3 ? `${placed.count} of 3 backed. ` : `${placed.count} backed. `) : ''}<span className="num font-semibold text-pad-ink">{usd(leftShown)}</span> left{L.round === 3 ? ' of your share' : ` in round ${roundWord(L.round)}`}.
              </p>
            </div>
            <div className="space-y-2.5">
              <button onClick={() => go('')} className={CTA} data-testid="another">Back another venture</button>
              <button onClick={() => go('account')} className="h-12 w-full rounded-control border-[1.5px] border-pad-line text-body font-semibold text-pad-ink">My bets</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
