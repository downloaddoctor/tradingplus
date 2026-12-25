import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useFullscreen } from './useFullscreen'
import type { Bar } from '@tradingplus/chart-engine'
import { formatPrice } from '@tradingplus/chart-engine'
import { useStore } from '../state/store'
import { Icon } from './Icon'
import { instrumentLabel } from '@tradingplus/data-adapters'
import { pageUnseen, showNotification } from '../alerts/notify'
import { PRICE_EVENT, PRICE_FLASH_MS, fireToast } from '../alerts/toastEvents'
import type { OrderKind, PriceToast, ToastExtra } from '../alerts/toastEvents'
import { fmtClock as clock } from '../format/format'
import {
  heldToast,
  priceAlertToast,
  rejectToast,
  scriptAlertToast,
  tradeToast
} from '../alerts/toastBuilders'

// the toast API lives in alerts/toastEvents.ts; re-exported for the components that already import it from here
export { fireToast }
export type { OrderKind }
import '../toasts.css'

interface AlertSource {
  // stable per indicator ('console' for the console script)
  id: string
  // false while the result is missing or belongs to another symbol/interval: nothing to record yet
  ready: boolean
  alerts: { bar: number; title: string }[]
  offset: number
}

export interface Toast {
  id: number
  title: string
  at: string
  symbol?: string
  // set for order toasts: picks the icon and hides Edit
  kind?: OrderKind
  leaving?: boolean
  // order toasts: headline, side and changed fields for the structured card
  extra?: ToastExtra
}

const ORDER_ICON: Record<OrderKind, [string, string]> = {
  placed: ['var(--color-accent)', 'm6 15 6-6 6 6'],
  modified: ['var(--color-up)', 'm5 12 5 5 9-10'],
  executed: ['var(--color-up)', 'm5 12 5 5 9-10'],
  cancelled: ['var(--color-muted)', 'M6 6l12 12M18 6 6 18'],
  rejected: ['var(--color-down)', 'M12 7v6M12 17h.01'],
  error: ['var(--color-down)', 'M12 7v6M12 17h.01'],
  info: ['var(--color-accent)', 'M12 8h.01M11 12h1v5h1'],
  held: ['#d99a1e', 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z'],
  alert: [
    'var(--color-accent)',
    'M10.268 21a2 2 0 0 0 3.464 0M4 17h16c-1.4-1.4-2-3-2-9a6 6 0 0 0-12 0c0 6-.6 7.6-2 9z'
  ]
}

interface AlertToastsProps {
  bars: Bar[]
  sources: AlertSource[]
  symbol: string
  // live or replay running: history alerts never toast, only ones firing on the newest bar
  active: boolean
  // changes with symbol or timeframe: alerts already present then are recorded, never toasted
  resetKey: string
  onEdit: () => void
}

const TOAST_MS = 20000
const MAX_TOASTS = 20

const TEST_EVENT = 'tradingplus:test-toast'

/** Short two-tone beep at the Settings → Alerts volume (no-op when muted or audio blocked). */
function beep(): void {
  const s = useStore.getState().canvasSettings
  if (!s.alertVolumeOn || s.alertVolume <= 0) return
  try {
    const ctx = new AudioContext()
    const gain = ctx.createGain()
    gain.gain.value = Math.min(1, s.alertVolume / 100) * 0.2
    gain.connect(ctx.destination)
    ;[880, 1175].forEach((f, i) => {
      const osc = ctx.createOscillator()
      osc.frequency.value = f
      osc.connect(gain)
      osc.start(ctx.currentTime + i * 0.12)
      osc.stop(ctx.currentTime + i * 0.12 + 0.1)
    })
    window.setTimeout(() => void ctx.close(), 500)
  } catch {
    // audio unavailable — toast still shows
  }
}

/** Fires n fake alerts (Settings → Alerts) a few hundred ms apart, like a live burst. */
export function fireTestToasts(n: number): void {
  for (let i = 0; i < n; i++) {
    window.setTimeout(() => {
      const price = (42800 + Math.random() * 300).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      })
      window.dispatchEvent(new CustomEvent<string>(TEST_EVENT, { detail: price }))
    }, i * 400)
  }
}

/** Fires one sample of every toast kind (Settings → Testing), a few hundred ms apart, so all the cards can be compared at once. */
export function fireAllTestToasts(): void {
  const sym = 'navia:RVNL-EQ'
  const samples: Array<() => void> = [
    () => priceAlertToast({ symbol: sym, price: 182.95 }),
    () =>
      tradeToast({
        kind: 'placed',
        title: 'Order sent to your broker for',
        symbol: sym,
        side: 'BUY',
        detail: '1 limit'
      }),
    () =>
      tradeToast({
        kind: 'modified',
        title: 'Order modified on',
        symbol: sym,
        side: 'BUY',
        detail: 'order',
        before: { price: 182.95, qty: 1, sl: 180 },
        after: { price: 182.75, qty: 2, sl: 179.5, tp: 190 }
      }),
    () =>
      tradeToast({
        kind: 'executed',
        title: 'Limit order executed on',
        symbol: sym,
        side: 'BUY',
        detail: '1 at 182.75'
      }),
    () =>
      tradeToast({ kind: 'cancelled', title: 'Cancel request sent for', symbol: sym, side: 'BUY' }),
    () => rejectToast(sym, 'Cannot place MIS orders at this time', 'BUY', '1 limit'),
    () =>
      heldToast(
        sym,
        'Exits armed',
        'Entry filled: this app watches the stop loss and target. Closing the app leaves the position unprotected',
        {
          side: 'BUY',
          quiet: true
        }
      ),
    () =>
      heldToast(sym, 'Stop loss hit', 'App-held level reached: position closed at market', {
        side: 'SELL'
      }),
    () =>
      heldToast(
        sym,
        'Exit watch ended',
        'Position closed: stop loss and target no longer watched',
        {
          quiet: true
        }
      )
  ]
  samples.forEach((fire, i) => window.setTimeout(fire, i * 400))
}

const svgProps = {
  fill: 'none',
  stroke: 'currentColor',
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const
}

export function ToastCard({
  toast,
  symbol,
  onEdit,
  onClose
}: {
  toast: Toast
  symbol: string
  onEdit: () => void
  onClose: () => void
}) {
  const x = toast.extra
  const color = toast.kind ? ORDER_ICON[toast.kind][0] : 'var(--color-accent)'
  const sideColor = x?.side === 'BUY' ? 'var(--color-up)' : 'var(--color-down)'
  return (
    <div className="pointer-events-auto flex items-stretch overflow-hidden rounded-md bg-bg shadow-lg ring-1 ring-border">
      <span className="w-1 shrink-0" style={{ background: color }} />
      <div className="min-w-0 flex-1 px-2.5 py-1.5">
        <div className="flex items-center gap-1.5 text-[12px] font-semibold text-fg">
          <svg
            viewBox="0 0 24 24"
            className="h-3.5 w-3.5 shrink-0"
            style={{ color }}
            strokeWidth="2"
            {...svgProps}
          >
            {toast.kind ? (
              <path d={ORDER_ICON[toast.kind][1]} />
            ) : (
              <>
                <path d="M10.268 21a2 2 0 0 0 3.464 0" />
                <path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326" />
              </>
            )}
          </svg>
          <span className="truncate">{instrumentLabel(toast.symbol ?? symbol)}</span>
          <span className="ms-auto shrink-0 font-mono text-[10px] font-normal text-muted">
            {toast.at}
          </span>
          <button
            type="button"
            title="Close"
            aria-label="Close"
            className="icon-btn h-4 w-4 shrink-0 text-fg2 hover:text-strong"
            onClick={onClose}
          >
            <Icon name="x" size={12} />
          </button>
        </div>
        {x?.head ? (
          <div className="mt-1 flex items-center gap-1.5 text-[12px]">
            <span className="shrink-0 font-semibold" style={{ color }}>
              {x.head}
            </span>
            {x.side && (
              <span
                className="shrink-0 rounded px-1 text-[10px] font-bold uppercase"
                style={{
                  color: sideColor,
                  background: 'color-mix(in srgb, ' + sideColor + ' 15%, transparent)'
                }}
              >
                {x.side}
              </span>
            )}
            {x.detail && (
              <span className="min-w-0 truncate text-fg2" title={x.detail}>
                {x.detail}
              </span>
            )}
            {toast.kind === 'alert' && (
              <button
                type="button"
                className="ms-auto shrink-0 text-[11px] text-accent hover:underline"
                onClick={onEdit}
              >
                Edit
              </button>
            )}
          </div>
        ) : (
          <div className="mt-0.5 flex items-center gap-2 text-[12px]">
            <span className="min-w-0 flex-1 truncate text-fg2" title={toast.title}>
              {toast.title}
            </span>
            {!toast.kind && (
              <button
                type="button"
                className="shrink-0 text-[11px] text-accent hover:underline"
                onClick={onEdit}
              >
                Edit
              </button>
            )}
          </div>
        )}
        {x?.note && (
          <div className="mt-1.5 break-words rounded bg-border/30 px-2 py-1 text-[11px] leading-snug text-fg2">
            {x.note}
          </div>
        )}
        {x?.changes && x.changes.length > 0 && (
          <div className="mt-1.5 flex flex-col gap-0.5 rounded bg-border/30 px-2 py-1 font-mono text-[11px]">
            {x.changes.map((c) => (
              <div key={c.label} className="flex items-center gap-1.5">
                <span className="w-10 shrink-0 text-muted">{c.label}</span>
                {c.from === undefined ? (
                  <span className="text-muted italic">not set</span>
                ) : (
                  <span className="text-muted line-through">{c.from}</span>
                )}
                <span className="text-fg2">→</span>
                <span
                  className="font-semibold"
                  style={{ color: c.to === undefined ? 'var(--color-down)' : color }}
                >
                  {c.to ?? 'removed'}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

/** Toast popups for script alerts that fire on the newest bar while live or replay is running.
 *  One alert shows alone; several collapse to the newest with a "Show more N" pill (expand to the
 *  full list, "Show less N" to collapse) and a round X that dismisses all. */
export const AlertToasts = memo(function AlertToasts({
  bars,
  sources,
  symbol,
  active,
  resetKey,
  onEdit
}: AlertToastsProps) {
  const symRef = useRef(symbol)
  symRef.current = symbol
  const keyRef = useRef(resetKey)
  const [toasts, setToasts] = useState<Toast[]>([])
  const [expanded, setExpanded] = useState(false)
  const fullscreen = useFullscreen()
  const seen = useRef(new Set<string>())
  // sources whose first result was already recorded as baseline (per symbol, interval and live/replay mode)
  const seededSrc = useRef(new Set<string>())
  const marks = useRef(new Map<string, number>())
  const nextId = useRef(1)
  const timers = useRef<number[]>([])

  // Mark toasts as leaving so the exit animation plays, then drop them after it ends.
  const dismiss = useCallback((ids: number[] | null) => {
    setToasts((prev) =>
      prev.map((x) => (ids === null || ids.includes(x.id) ? { ...x, leaving: true } : x))
    )
    timers.current.push(
      window.setTimeout(() => setToasts((prev) => prev.filter((x) => !x.leaving)), 220)
    )
  }, [])

  const push = useCallback(
    (titles: string[], sym?: string, kind?: OrderKind, extra?: ToastExtra) => {
      if (!extra?.quiet) beep()
      useStore
        .getState()
        .addAlertLog(titles.map((title) => ({ title, symbol: sym ?? symRef.current, kind, extra })))
      // away from the page: also raise a system notification
      if (pageUnseen()) {
        for (const t of titles) void showNotification(instrumentLabel(sym ?? symRef.current), t)
      }
      const at = clock()
      const added = titles.map((title) => ({
        id: nextId.current++,
        title,
        kind,
        extra,
        at,
        symbol: sym ?? symRef.current
      }))
      setToasts((prev) => [...prev, ...added].slice(-MAX_TOASTS))
      if (!useStore.getState().canvasSettings.toastAutoHide) return
      for (const t of added) {
        timers.current.push(window.setTimeout(() => dismiss([t.id]), TOAST_MS))
      }
    },
    [dismiss]
  )

  useEffect(() => {
    // Test toast: add a real price alert next to the live price and trigger it, so the
    // line + label flash exactly like a real crossing, then it is removed.
    const on = () => {
      const last = bars[bars.length - 1]
      if (!last) return
      const price = last.close * (1 + (Math.random() - 0.5) * 0.002)
      useStore.getState().addPriceAlert(price)
      const list = useStore.getState().priceAlerts
      const added = list[list.length - 1]
      if (!added) return
      useStore.getState().triggerPriceAlert(added.id)
      push([`${symbol} Crossing ${formatPrice(price)}`], symbol, 'alert', {
        head: 'Price alert',
        detail: 'Crossing ' + formatPrice(price)
      })
      timers.current.push(
        window.setTimeout(() => useStore.getState().removePriceAlert(added.id), PRICE_FLASH_MS)
      )
    }
    window.addEventListener(TEST_EVENT, on)
    return () => window.removeEventListener(TEST_EVENT, on)
  }, [push, symbol, bars])

  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<PriceToast>).detail
      push([d.title], d.symbol, d.kind, d)
    }
    window.addEventListener(PRICE_EVENT, on)
    return () => window.removeEventListener(PRICE_EVENT, on)
  }, [push])

  useEffect(() => {
    const ts = timers.current
    return () => ts.forEach((t) => window.clearTimeout(t))
  }, [])

  useEffect(() => {
    if (toasts.length < 2 && expanded) setExpanded(false)
  }, [toasts.length, expanded])

  useEffect(() => {
    // new symbol, interval or live/replay switch: every source gets a new baseline
    if (keyRef.current !== resetKey) {
      keyRef.current = resetKey
      seen.current.clear()
      seededSrc.current.clear()
      marks.current.clear()
    }
    if (!active || bars.length === 0) {
      seen.current.clear()
      seededSrc.current.clear()
      marks.current.clear()
      return
    }
    const lastTime = bars[bars.length - 1].time
    const fresh: string[] = []
    for (const src of sources) {
      if (!src.ready) continue
      const sid = resetKey + '|' + src.id
      if (!seededSrc.current.has(sid)) {
        // first result of this indicator on this symbol: everything it already has is history, never toasted
        seededSrc.current.add(sid)
        for (const a of src.alerts) {
          const bar = bars[src.offset + a.bar]
          if (bar) seen.current.add(sid + '|' + a.title + '@' + bar.time)
        }
        marks.current.set(sid, lastTime)
        continue
      }
      // a replay step back leaves the watermark in the future
      let mark = Math.min(marks.current.get(sid) ?? lastTime, lastTime)
      let newest = mark
      // alerts are ordered by bar: walk back from the end and stop at the watermark
      for (let i = src.alerts.length - 1; i >= 0; i--) {
        const a = src.alerts[i]
        const bar = bars[src.offset + a.bar]
        if (!bar) continue
        if (bar.time <= mark) break
        const key = sid + '|' + a.title + '@' + bar.time
        if (seen.current.has(key)) continue
        seen.current.add(key)
        fresh.push(a.title)
        if (bar.time > newest) newest = bar.time
      }
      mark = newest
      marks.current.set(sid, mark)
    }
    if (fresh.length === 0) return
    for (const title of fresh) scriptAlertToast(title, symRef.current)
  }, [bars, sources, active, resetKey])

  if (toasts.length === 0) return null
  const many = toasts.length > 1
  const shown = many && !expanded ? toasts.slice(-1) : toasts
  const close = (id: number) => dismiss([id])
  return createPortal(
    <div
      className={
        'pointer-events-none fixed bottom-10 z-[var(--z-login)] flex max-h-[85%] w-64 flex-col gap-2 ' +
        (fullscreen
          ? 'start-5'
          : 'start-5 max-md:bottom-[calc(85px+env(safe-area-inset-bottom))] md:start-16')
      }
    >
      {many && (
        <div className="pointer-events-auto relative z-[var(--z-chart-base)] -mb-[14px] flex shrink-0 items-center justify-end gap-2 pe-2">
          <button
            type="button"
            className="flex h-7 items-center gap-1.5 rounded-full bg-bg px-3 text-[13px] font-medium text-fg shadow-lg ring-1 ring-border hover:bg-border"
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? 'Show less' : 'Show more'}
            <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-fg px-1 text-[11px] font-bold text-bg">
              {toasts.length}
            </span>
          </button>
          <button
            type="button"
            title="Close all"
            aria-label="Close all"
            className="flex h-7 w-7 items-center justify-center rounded-full bg-bg text-fg2 shadow-lg ring-1 ring-border hover:bg-border hover:text-strong"
            onClick={() => dismiss(null)}
          >
            <Icon name="x" size={16} />
          </button>
        </div>
      )}
      <div
        className={
          'flex min-h-0 flex-col gap-2 ' +
          (expanded
            ? 'pointer-events-auto overflow-y-auto'
            : 'relative ' + (toasts.length > 2 ? 'pb-3' : 'pb-1.5'))
        }
      >
        {many && !expanded && toasts.length > 2 && (
          <div className="pointer-events-none absolute inset-x-5 bottom-0 h-8 rounded-lg bg-bg ring-1 ring-border" />
        )}
        {many && !expanded && (
          <div
            className={
              'pointer-events-none absolute inset-x-2.5 h-8 rounded-lg bg-bg ring-1 ring-border ' +
              (toasts.length > 2 ? 'bottom-1.5' : 'bottom-0')
            }
          />
        )}
        {shown.map((t) => (
          <div key={t.id} className={(t.leaving ? 'toast-out' : 'toast-in') + ' relative shrink-0'}>
            <ToastCard
              toast={t}
              symbol={symbol}
              onEdit={() => {
                onEdit()
                close(t.id)
              }}
              onClose={() => close(t.id)}
            />
          </div>
        ))}
      </div>
    </div>,
    document.body
  )
})
