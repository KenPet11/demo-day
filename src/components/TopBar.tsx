import { useStore } from '@/app/store'
import { LiveDot, Mark, useNow } from '@/components/bits'
import { clock, roundWord, usdShort } from '@/lib/format'
import { go } from '@/lib/router'

/** What is live right now: an open round and its countdown, or nothing. */
export function useLiveRound() {
  const { guide, account } = useStore()
  const now = useNow()
  const rounds = account?.rounds ?? guide?.rounds ?? []
  const open = rounds.find((r) => r.opens_at && Date.parse(r.opens_at) <= now && (!r.closes_at || Date.parse(r.closes_at) > now))
  const msLeft = open?.closes_at ? Date.parse(open.closes_at) - now : null
  return { open, msLeft, rounds, now }
}

export function TopBar() {
  const { account, token, kind, askWho, guide } = useStore()
  const { open, msLeft } = useLiveRound()
  const mine = account && open ? account.rounds.find((r) => r.round === open.round) : null
  const everOpened = (guide?.rounds ?? []).some((r) => r.opens_at)
  const showSetup = !token && (kind !== 'password' || everOpened)

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-bg/85 backdrop-blur-md">
      <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-3 px-4">
        <button onClick={() => go('')} className="flex items-center gap-2.5" aria-label="Demo Day, all ventures">
          <Mark className="size-7" />
          <span className="text-lead font-semibold tracking-tight">Demo Day</span>
        </button>
        {account ? (
          <button onClick={() => go('account')} className="flex items-center gap-2 rounded-pill border border-line-strong bg-surface py-1.5 pl-3 pr-3.5 text-small">
            <span className="max-w-[9rem] truncate text-ink-soft">{account.person.name.split(' ')[0]}</span>
            {mine && mine.money > 0 && <span className="num font-semibold text-money">{usdShort(mine.left)}</span>}
          </button>
        ) : showSetup ? (
          <button onClick={() => askWho(true)} className="rounded-pill bg-money px-3.5 py-1.5 text-small font-semibold text-money-ink">
            Get your $1M
          </button>
        ) : null}
      </div>
      {open && (
        <div className="border-t border-line bg-surface">
          <div className="mx-auto flex h-9 w-full max-w-5xl items-center justify-between px-4 text-small">
            <span className="flex items-center gap-2 text-ink-soft"><LiveDot />{open.round === 3 ? 'Pitches are live' : `Round ${roundWord(open.round)} is live`}</span>
            {msLeft !== null && <span className="num font-semibold text-ink" aria-live="off">{clock(msLeft)} left</span>}
          </div>
        </div>
      )}
    </header>
  )
}
