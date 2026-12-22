import { useEffect, useRef } from 'react'
import { formatCrosshairTime, formatPrice } from '@tradingplus/chart-engine'
import type { Viewport } from '@tradingplus/chart-engine'
import { getCrosshair, subscribeCrosshair } from '../chart/crosshairStore'

/**
 * Crosshair price tag (HTML). It moves from a crosshairStore subscription straight onto the DOM node,
 * so a mouse move renders no React and paints no canvas. Mount inside the price AxisBar.
 */
export function CrosshairPriceLabel({ viewport }: { viewport: Viewport }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => {
      const c = getCrosshair()
      const span = viewport.top - viewport.bottom || 1
      const frac = c ? (c.price - viewport.bottom) / span : NaN
      if (!c || !Number.isFinite(frac) || frac < 0 || frac > 1) {
        el.style.display = 'none'
        return
      }
      el.style.display = 'flex'
      el.style.top = (1 - frac) * 100 + '%'
      el.textContent = formatPrice(c.price)
    }
    update()
    return subscribeCrosshair(update)
  }, [viewport])
  return (
    <div
      ref={ref}
      aria-hidden="true"
      style={{ display: 'none' }}
      className="pointer-events-none absolute left-0 right-0 z-[var(--z-overlay)] h-[18px] -translate-y-1/2 items-center bg-raised pl-[9px] text-[11px] font-semibold text-strong"
    />
  )
}

/** Crosshair time tag (HTML), moved by store subscription like the price tag. Mount inside the time AxisBar. */
export function CrosshairTimeLabel({
  viewport,
  barSeconds
}: {
  viewport: Viewport
  barSeconds: number
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => {
      const c = getCrosshair()
      if (!c || c.time < viewport.left || c.time > viewport.right) {
        el.style.display = 'none'
        return
      }
      const span = viewport.right - viewport.left || 1
      el.style.display = 'flex'
      el.style.left = ((c.time - viewport.left) / span) * 100 + '%'
      el.textContent = formatCrosshairTime(c.time, span, barSeconds)
    }
    update()
    return subscribeCrosshair(update)
  }, [viewport, barSeconds])
  return (
    <div
      ref={ref}
      aria-hidden="true"
      style={{ display: 'none' }}
      className="pointer-events-none absolute bottom-0.5 z-[var(--z-overlay)] h-5 -translate-x-1/2 items-center whitespace-nowrap bg-raised px-2 text-[11px] text-strong"
    />
  )
}
