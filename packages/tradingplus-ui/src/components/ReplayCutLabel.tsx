import { formatCrosshairTime } from '@tradingplus/chart-engine'
import type { Viewport } from '@tradingplus/chart-engine'
import { useReplayCut } from '../chart/replayCutStore'

/** 'Re: <time>' tag of the replay start picker, on the time axis like the crosshair time tag. Mount inside the time AxisBar. */
export function ReplayCutLabel({ viewport }: { viewport: Viewport }) {
  const cut = useReplayCut()
  if (cut === null || cut < viewport.left || cut > viewport.right) return null
  const span = viewport.right - viewport.left || 1
  return (
    <div
      aria-hidden="true"
      style={{ left: ((cut - viewport.left) / span) * 100 + '%' }}
      className="pointer-events-none absolute bottom-0 z-[var(--z-hud)] flex h-6 -translate-x-1/2 items-center whitespace-nowrap bg-accent px-2 text-[11px] font-semibold text-on-accent"
    >
      {'Re: ' + formatCrosshairTime(Math.floor(cut / 60) * 60, 0)}
    </div>
  )
}
