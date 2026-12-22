import { useCallback } from 'react'
import type { MutableRefObject } from 'react'
import type { Bar, Viewport } from '@tradingplus/chart-engine'
import { useStore } from '../state/store'
import type { TradeUi } from '../state/store'

interface ChartJumpsDeps {
  displayBars: Bar[]
  timeframe: number
  viewportRef: MutableRefObject<Viewport | null>
  glideRef: MutableRefObject<(left: number) => void>
  barTime: (bar: number) => number | null
  enableAutoFit: () => void
  onViewport: (vp: Viewport) => void
}

/** Jumps from the navigator and the strategy report: centre on a time or trade, or replay from it. */
export function useChartJumps({
  displayBars,
  timeframe,
  viewportRef,
  glideRef,
  barTime,
  enableAutoFit,
  onViewport
}: ChartJumpsDeps) {
  // Navigator: start a paused replay at the given chart time (clamped to the loaded data).
  const replayFrom = useCallback(
    (t: number) => {
      if (displayBars.length === 0) return
      const first = displayBars[0].time
      const last = displayBars[displayBars.length - 1].time
      const t0 = Math.min(last, Math.max(first, t))
      useStore
        .getState()
        .setReplay({ picking: false, active: true, playing: false, start: t0, time: t0 })
    },
    [displayBars]
  )

  // Centre the view on a label; top/bottom pass through unchanged so sticky AUTO re-fits price.
  const goToLabel = useCallback(
    (t: number) => {
      const vp = viewportRef.current
      if (!vp) return
      const span = vp.right - vp.left
      // Navigating turns price AUTO on (ref is set synchronously, so onViewport re-fits price).
      enableAutoFit()
      glideRef.current(t - span / 2)
    },
    [enableAutoFit]
  )

  // Strategy report: jump to a trade (entry..exit with padding) or replay it from just before entry.
  const focusTrade = useCallback(
    (t: TradeUi) => {
      const a = barTime(t.entryBar)
      const b = barTime(t.exitBar)
      const vp = viewportRef.current
      if (a === null || b === null || !vp) return
      const pad = Math.max((timeframe || 60) * 10, (b - a) * 0.5)
      enableAutoFit()
      onViewport({ ...vp, left: a - pad, right: b + pad })
    },
    [barTime, timeframe, enableAutoFit, onViewport]
  )
  const replayTrade = useCallback(
    (t: TradeUi) => {
      const a = barTime(t.entryBar)
      if (a === null) return
      const t0 = Math.max(displayBars[0]?.time ?? a, a - (timeframe || 60) * 15)
      useStore
        .getState()
        .setReplay({ picking: false, active: true, playing: false, start: t0, time: t0 })
    },
    [barTime, timeframe, displayBars]
  )

  return { replayFrom, goToLabel, focusTrade, replayTrade }
}
