import { useStore } from '@/app/store'
import { useLiveRound } from '@/components/TopBar'
import type { Venture } from '@/lib/api'
import { ROUND_TIMES } from '@/lib/config'
import { roundWord } from '@/lib/format'

/** The bar under a profile. Stage 3: it says when investing opens. Stage 5 puts the money behind it. */
export function InvestBar({ venture }: { venture: Venture }) {
  const { account } = useStore()
  const { rounds } = useLiveRound()
  const r = rounds.find((x) => x.round === venture.round)
  const closed = !!r?.closes_at && Date.parse(r.closes_at) <= Date.now()
  const own = account?.blocked.includes(venture.n)
  const line = own
    ? 'This one is yours or your partner’s. Your money goes to the others.'
    : closed
      ? `Round ${roundWord(venture.round)} is locked.`
      : `Investing opens when round ${roundWord(venture.round)} starts, Tuesday at ${ROUND_TIMES[venture.round]}.`
  return (
    <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-bg">
      <div className="safe-bottom mx-auto flex w-full max-w-2xl items-center gap-3 px-4 pt-3">
        <p className="flex-1 text-small text-ink-muted">{line}</p>
      </div>
    </div>
  )
}
