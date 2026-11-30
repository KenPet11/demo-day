import { ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import { useStore } from '@/app/store'
import { pad2, roundWord, usd } from '@/lib/format'
import { go } from '@/lib/router'

/** Your own account: what you hold, what you placed. Nobody else's, and no totals. */
export function AccountScreen() {
  const { account, guide, askWho, startOver } = useStore()
  const [asking, setAsking] = useState(false)
  if (!account) {
    return (
      <main className="mx-auto max-w-2xl px-4 pt-16">
        <h1 className="display text-title">You have not picked a name yet.</h1>
        <button onClick={() => askWho(true)} className="mt-4 text-money underline underline-offset-4">Tell us who is backing</button>
        <button onClick={startOver} data-testid="start-over" className="mt-10 block text-small text-ink-muted underline underline-offset-4">Start over on this phone</button>
      </main>
    )
  }
  const first = account.person.name.split(' ')[0]
  const name = (n: number) => guide?.ventures.find((v) => v.n === n)?.name ?? `Venture ${n}`
  const rounds = account.rounds.filter((r) => r.money > 0)
  return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-24">
      <button onClick={() => go('')} className="mt-4 flex items-center gap-1.5 py-2 text-small text-ink-muted hover:text-ink"><ArrowLeft className="size-4" aria-hidden="true" /> All ventures</button>
      <h1 className="display mt-3 text-hero">{account.person.name}</h1>
      {rounds.length === 0 && <p className="mt-4 text-lead text-ink-soft">You hold no money in this game.</p>}
      {rounds.map((r) => {
        const bets = account.investments.filter((b) => b.round === r.round)
        return (
          <section key={r.round} className="mt-9">
            <div className="flex items-baseline justify-between border-b border-line-strong pb-2">
              <h2 className="text-lead font-semibold">{r.round === 3 ? 'The pitches' : `Round ${roundWord(r.round)}`}</h2>
              <p className="num text-small text-ink-muted"><span className="font-semibold text-money">{usd(r.left)}</span> left of {usd(r.money)}</p>
            </div>
            {bets.length === 0 ? (
              <p className="py-4 text-small text-ink-muted">Nothing placed yet</p>
            ) : (
              <ul>
                {bets.map((b) => (
                  <li key={b.venture} className="border-b border-line py-3.5">
                    <button onClick={() => go(`venture/${b.venture}`)} className="flex w-full items-baseline justify-between gap-4 text-left">
                      <span className="min-w-0"><span className="num mr-2 text-ink-muted">{pad2(b.venture)}</span><span className="font-semibold">{name(b.venture)}</span></span>
                      <span className="num shrink-0 font-semibold text-money">{usd(b.amount)}</span>
                    </button>
                    <p className="mt-1 text-small text-ink-soft">{b.reason}</p>
                    {b.followup && <p className="mt-1 text-micro text-ink-muted">You asked to follow up{b.contact ? `: ${b.contact}` : ''}.</p>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )
      })}
      {account.cx && (
        <section className="mt-9" data-testid="account-vote">
          <div className="flex items-baseline justify-between border-b border-line-strong pb-2">
            <h2 className="text-lead font-semibold">Best customer experience</h2>
            <p className="text-small text-ink-muted">{account.cx.state === 'open' ? 'Voting is open' : account.cx.state === 'closed' ? 'Voting is closed' : 'Opens with round one'}</p>
          </div>
          {account.cx.vote ? (
            <button onClick={() => go(`venture/${account.cx!.vote}`)} className="flex w-full items-baseline justify-between gap-4 border-b border-line py-3.5 text-left">
              <span className="min-w-0"><span className="num mr-2 text-ink-muted">{pad2(account.cx.vote)}</span><span className="font-semibold">{name(account.cx.vote)}</span></span>
              <span className="shrink-0 text-small font-semibold text-money">Your one vote</span>
            </button>
          ) : <p className="py-4 text-small text-ink-muted">{account.cx.state === 'closed' ? 'You did not vote' : 'Your one vote is not placed yet. Open any venture to give it'}</p>}
        </section>
      )}
      {/* quiet, at the very bottom of a screen nobody is on mid-bet, and it takes two taps */}
      {!asking ? (
        <button onClick={() => setAsking(true)} data-testid="start-over" className="mt-12 text-small text-ink-muted underline underline-offset-4">Not {first}? Start over on this phone</button>
      ) : (
        <section className="mt-12 rounded-card border border-line-strong bg-surface p-4" data-testid="start-over-ask">
          <p className="text-body text-ink">This phone forgets {first} and goes back to the first screen. Every bet already placed stays as it is.</p>
          <div className="mt-3 flex gap-2.5">
            <button onClick={startOver} data-testid="start-over-yes" className="h-11 rounded-control bg-ink px-5 text-small font-semibold text-bg">Start over</button>
            <button onClick={() => setAsking(false)} className="h-11 rounded-control border border-line-strong px-5 text-small font-semibold text-ink">Stay as {first}</button>
          </div>
        </section>
      )}
    </main>
  )
}
