import { useEffect, useState } from 'react'
import { Clock, ShieldCheck } from 'lucide-react'

/** The escrow review window. Fixed by policy — mirrors the SQL constant (24). */
export const AUTO_RELEASE_HOURS = 24
const WINDOW_MS = AUTO_RELEASE_HOURS * 60 * 60 * 1000

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

/** "23h 41m 09s" — or "41m 09s" when under an hour. */
function formatRemaining(msLeft: number): string {
  const total = Math.max(0, Math.floor(msLeft / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return h > 0 ? `${h}h ${pad(m)}m ${pad(s)}s` : `${pad(m)}m ${pad(s)}s`
}

function formatDeadline(deadline: Date): string {
  return deadline.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
}

interface AutoReleaseCountdownProps {
  /** Delivery timestamp. The 24-hour timer starts here and nowhere else. */
  deliveredAt?: string | null
  /** Role of the viewer, so the copy says who receives the money / who pays. */
  viewer: 'client' | 'freelancer'
  /** Label for the delivered item, e.g. a milestone title. */
  itemLabel?: string
  compact?: boolean
  className?: string
}

/**
 * Live escrow auto-release countdown. Both parties render the same deadline
 * (delivered_at + 24h) from data they already may read, so the two sides can
 * never see different timers. The server is the authority: the release RPCs
 * re-check the elapsed window, so a wrong device clock only affects display.
 */
export function AutoReleaseCountdown({
  deliveredAt,
  viewer,
  itemLabel,
  compact = false,
  className = '',
}: AutoReleaseCountdownProps) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!deliveredAt) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [deliveredAt])

  const deliveredMs = deliveredAt ? new Date(deliveredAt).getTime() : NaN
  if (!deliveredAt || !Number.isFinite(deliveredMs)) return null

  const deadline = new Date(deliveredMs + WINDOW_MS)
  const msLeft = deliveredMs + WINDOW_MS - now
  const released = msLeft <= 0

  const who = viewer === 'client'
    ? 'the escrow releases to the freelancer automatically'
    : 'the escrow releases to your wallet automatically'

  if (compact) {
    return (
      <span
        className={`inline-flex items-center gap-1 font-medium ${released ? 'text-emerald-700' : 'text-violet-700'} ${className}`}
      >
        <Clock className="w-3.5 h-3.5" />
        {released ? 'Auto-releasing now' : `Auto-releases in ${formatRemaining(msLeft)}`}
      </span>
    )
  }

  return (
    <div
      className={`rounded-xl border p-3.5 text-left ${released ? 'bg-emerald-50 border-emerald-200' : 'bg-violet-50 border-violet-200'} ${className}`}
      role="timer"
      aria-live="polite"
    >
      <div className="flex items-center justify-between gap-2">
        <p className={`text-xs font-bold flex items-center gap-1.5 ${released ? 'text-emerald-800' : 'text-violet-800'}`}>
          {released ? <ShieldCheck className="w-4 h-4" /> : <Clock className="w-4 h-4" />}
          {released ? 'Auto-release in progress' : 'Escrow auto-release timer'}
        </p>
        <span className={`text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full ${released ? 'bg-emerald-100 text-emerald-700' : 'bg-violet-100 text-violet-700'}`}>
          24 hours
        </span>
      </div>

      <p className={`mt-2 text-2xl font-bold tabular-nums ${released ? 'text-emerald-800' : 'text-violet-900'}`}>
        {released ? '00h 00m 00s' : formatRemaining(msLeft)}
      </p>

      <p className={`text-xs mt-1 leading-relaxed ${released ? 'text-emerald-700' : 'text-violet-700'}`}>
        {itemLabel ? <><strong>{itemLabel}</strong> — </> : null}
        Delivered {formatDeadline(new Date(deliveredMs))}. On {formatDeadline(deadline)}, {who}.
        {released ? ' The release is being processed now.' : ' The timer is the same on both sides and cannot be extended.'}
      </p>

      {!released && (
        <p className="text-[11px] mt-1 text-violet-600">
          {viewer === 'client'
            ? 'Approve early from here if the work is correct. After the deadline no action is needed — the release is automatic.'
            : 'No action is needed. The release is automatic and the client cannot delay it.'}
        </p>
      )}
    </div>
  )
}

export default AutoReleaseCountdown
