import { useEffect, useState } from 'react'
import { serverNow } from '@/lib/api'
import { initials } from '@/lib/format'
import { cn } from '@/lib/utils'

/** The class mark: the crimson ring, the peak, the ember. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={cn('block', className)} aria-hidden="true" focusable="false">
      <circle cx="32" cy="36" r="22" fill="none" stroke="var(--brand)" strokeWidth="5" />
      <path d="M21 45 L32 27 L43 45" fill="none" stroke="var(--ink)" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="32" cy="14" r="7" fill="var(--money)" stroke="var(--bg)" strokeWidth="3" />
    </svg>
  )
}

/** A builder's face; if there is none, their initials on the spark. */
export function Face({ src, name, className }: { src: string | null; name: string | null; className?: string }) {
  const [broken, setBroken] = useState(false)
  useEffect(() => setBroken(false), [src])
  return (
    <span
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-money-wash font-semibold text-money ring-1 ring-line-strong',
        className,
      )}
    >
      {src && !broken ? (
        <img src={src} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} className="h-full w-full object-cover" />
      ) : (
        <span aria-hidden="true">{initials(name)}</span>
      )}
    </span>
  )
}

/** Ticks once a second on the server's clock. */
export function useNow(every = 1000): number {
  const [now, setNow] = useState(serverNow)
  useEffect(() => {
    const id = setInterval(() => setNow(serverNow()), every)
    return () => clearInterval(id)
  }, [every])
  return now
}

export function LiveDot({ className }: { className?: string }) {
  return <span className={cn('live-dot inline-block size-[7px] rounded-full bg-live', className)} aria-hidden="true" />
}
