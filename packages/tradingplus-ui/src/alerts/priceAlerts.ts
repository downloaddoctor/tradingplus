import { useEffect, useRef } from 'react'
import { BoundedMap } from '@tradingplus/data-adapters'
import type { Bar } from '@tradingplus/chart-engine'
import { PRICE_FLASH_MS } from './toastEvents'
import { alertHit } from './priceAlertMeta'
import { priceAlertToast } from './toastBuilders'
import { useStore } from '../state/store'

// Data older than this (plus two bars) is a stored cache, not a live price
const STALE_SECONDS = 1200

// 'Every time' alerts fire at most once per minute while the condition holds
const EVERY_MS = 60000
const lastFired = new BoundedMap<string, number>(256, EVERY_MS)

/** Fires the price alerts of `symbol` met since the previous data update (once-only alerts are then removed). */
export function usePriceAlerts(bars: Bar[], symbol: string): void {
  const prev = useRef<{
    symbol: string
    time: number
    close: number
    high: number
    low: number
  } | null>(null)

  useEffect(() => {
    useStore.getState().setChartSymbol(symbol)
  }, [symbol])

  useEffect(() => {
    const last = bars[bars.length - 1]
    if (!last) return
    const real = (b: Bar) => b.rt ?? b.time
    const time = real(last)
    const step = bars.length > 1 ? time - real(bars[bars.length - 2]) : 60
    if (Date.now() / 1000 - time > STALE_SECONDS + step * 2) return
    const before = prev.current
    prev.current = { symbol, time, close: last.close, high: last.high, low: last.low }
    if (!before || before.symbol !== symbol) return

    let high = Math.max(before.close, last.close)
    let low = Math.min(before.close, last.close)
    for (let i = bars.length - 1; i >= 0 && real(bars[i]) >= before.time; i--) {
      const b = bars[i]
      // the previously seen candle only counts where its range has grown since
      const same = real(b) === before.time
      if (!same || b.high > before.high) high = Math.max(high, b.high)
      if (!same || b.low < before.low) low = Math.min(low, b.low)
    }

    const { priceAlerts, firingAlerts, removePriceAlert, triggerPriceAlert, untriggerPriceAlert } =
      useStore.getState()
    const now = Date.now()
    for (const a of priceAlerts) {
      if (a.symbol !== symbol) continue
      if (a.expires && now > a.expires) {
        removePriceAlert(a.id)
        continue
      }
      if (firingAlerts.includes(a.id)) continue
      if (!alertHit(a, before.close, last.close, high, low)) continue
      const every = a.trigger === 'every'
      if (every) {
        if (now - (lastFired.get(a.id) ?? 0) < EVERY_MS) continue
        lastFired.set(a.id, now)
      }
      priceAlertToast(a)
      // the price label flashes (PriceAlertLines), then the alert is removed (once) or re-armed (every time)
      triggerPriceAlert(a.id)
      window.setTimeout(
        () => (every ? untriggerPriceAlert(a.id) : removePriceAlert(a.id)),
        PRICE_FLASH_MS
      )
    }
  }, [bars, symbol])
}
