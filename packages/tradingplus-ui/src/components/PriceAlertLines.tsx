import { useEffect, useRef } from 'react'
import type { PointerEvent } from 'react'
import type { Viewport } from '@tradingplus/chart-engine'
import { formatPrice } from '@tradingplus/chart-engine'
import { useStore } from '../state/store'
import { Icon } from './Icon'

/** Price-axis labels of triggered alerts (light grey bg, flashing with the line). Mount inside the price axis. */
export function AlertPriceLabels({ viewport }: { viewport: Viewport }) {
  const alerts = useStore((s) => s.priceAlerts)
  const symbol = useStore((s) => s.chartSymbol)
  const firing = useStore((s) => s.firingAlerts)
  const span = viewport.top - viewport.bottom || 1
  return (
    <>
      {alerts.map((a) => {
        if (a.symbol !== symbol || !firing.includes(a.id)) return null
        const frac = (a.price - viewport.bottom) / span
        if (!Number.isFinite(frac) || frac < 0 || frac > 1) return null
        return (
          <div
            key={a.id}
            className="alert-flash pointer-events-none absolute left-0 right-0 z-[var(--z-overlay)] flex h-5 translate-y-[-50%] items-center bg-fg px-1.5 text-[11px] font-semibold leading-none text-bg"
            style={{ top: (1 - frac) * 100 + '%' }}
          >
            <span className="absolute right-full top-0 flex h-5 w-5 items-center justify-center rounded-l bg-fg text-bg">
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="13" r="8" />
                <path d="M12 9v4l2 2" />
                <path d="M5 3 2 6" />
                <path d="m22 6-3-3" />
                <path d="M6.38 18.7 4 21" />
                <path d="M17.64 18.67 20 21" />
              </svg>
            </span>
            {formatPrice(a.price)}
          </div>
        )
      })}
    </>
  )
}

/** Draggable dashed price alert lines with a triangle at the right end. */
export function PriceAlertLines({ viewport }: { viewport: Viewport }) {
  const alerts = useStore((s) => s.priceAlerts)
  const symbol = useStore((s) => s.chartSymbol)
  const show = useStore((s) => s.canvasSettings.alertLines)
  const color = useStore((s) => s.canvasSettings.alertLinesColor)
  const interactive = useStore(
    (s) => (s.tool === 'cursor' || s.tool === 'crosshair') && !s.replay.picking
  )
  const updatePriceAlert = useStore((s) => s.updatePriceAlert)
  const removePriceAlert = useStore((s) => s.removePriceAlert)
  const firing = useStore((s) => s.firingAlerts)
  const rootRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ id: string; price: number } | null>(null)
  const lineRefs = useRef(new Map<string, HTMLDivElement>())
  const span = viewport.top - viewport.bottom || 1

  // While dragging only the DOM moves: the store (and the trigger check) gets the price on release.
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    const rect = rootRef.current?.getBoundingClientRect()
    if (!drag || !rect || rect.height <= 0) return
    const y = Math.min(rect.height, Math.max(0, e.clientY - rect.top))
    drag.price = viewport.top - (y / rect.height) * span
    const line = lineRefs.current.get(drag.id)
    if (!line) return
    line.style.top = (y / rect.height) * 100 + '%'
    const label = line.querySelector('[data-price]')
    if (label) label.textContent = formatPrice(drag.price)
  }
  const drop = () => {
    const drag = dragRef.current
    dragRef.current = null
    if (drag) updatePriceAlert(drag.id, drag.price)
  }

  // Wheel over an alert line must zoom the chart, not the page: swallow the event here and replay it on the element underneath.
  useEffect(() => {
    const root = rootRef.current
    if (!show || !root) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      e.stopPropagation()
      const under = document
        .elementsFromPoint(e.clientX, e.clientY)
        .find((el) => !root.contains(el) && el !== document.documentElement && el !== document.body)
      if (!under) return
      under.dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          clientX: e.clientX,
          clientY: e.clientY,
          deltaX: e.deltaX,
          deltaY: e.deltaY,
          deltaMode: e.deltaMode,
          ctrlKey: e.ctrlKey,
          shiftKey: e.shiftKey,
          altKey: e.altKey,
          metaKey: e.metaKey
        })
      )
    }
    root.addEventListener('wheel', onWheel, { passive: false })
    return () => root.removeEventListener('wheel', onWheel)
  }, [show])

  if (!show) return null
  return (
    <div ref={rootRef} className="pointer-events-none absolute inset-0 z-[var(--z-overlay)]">
      {alerts.map((a) => {
        if (a.symbol !== symbol) return null
        const frac = (a.price - viewport.bottom) / span
        if (!Number.isFinite(frac) || frac < 0 || frac > 1) return null
        return (
          <div
            key={a.id}
            ref={(el) => {
              if (el) lineRefs.current.set(a.id, el)
              else lineRefs.current.delete(a.id)
            }}
            className={
              'group absolute left-0 right-0 h-[10px] max-md:h-6 -translate-y-1/2 touch-none'
            }
            style={{
              top: (1 - frac) * 100 + '%',
              cursor: 'ns-resize',
              pointerEvents: interactive && !firing.includes(a.id) ? 'auto' : 'none'
            }}
            onPointerDown={(e) => {
              if (e.button !== 0) return
              e.stopPropagation()
              e.preventDefault()
              e.currentTarget.setPointerCapture(e.pointerId)
              dragRef.current = { id: a.id, price: a.price }
            }}
            onDoubleClick={() => useStore.getState().setAlertEditId(a.id)}
            onPointerMove={move}
            onPointerUp={drop}
            onPointerCancel={drop}
          >
            <div
              className="absolute left-0 right-0 top-[5px] h-px opacity-70 transition-all duration-150 group-hover:top-[4px] group-hover:h-[2px] group-hover:opacity-100"
              style={{
                backgroundImage:
                  'repeating-linear-gradient(to right, ' + color + ' 0 4px, transparent 4px 8px)'
              }}
            />
            <div
              className="absolute left-full top-[0.5px] h-0 w-0 border-y-[5px] border-l-8 border-y-transparent"
              style={{ borderLeftColor: color }}
            />
            <button
              type="button"
              title="Remove alert"
              aria-label="Remove alert"
              className="pointer-events-none absolute right-10 top-1/2 flex h-[18px] w-[18px] -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-bg opacity-0 shadow-md ring-1 ring-border transition-all duration-150 hover:scale-110 hover:bg-down hover:text-bg group-hover:pointer-events-auto group-hover:opacity-100 max-md:pointer-events-auto max-md:opacity-100"
              style={{ color }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => removePriceAlert(a.id)}
            >
              <Icon name="x" size={11} />
            </button>
          </div>
        )
      })}
    </div>
  )
}
