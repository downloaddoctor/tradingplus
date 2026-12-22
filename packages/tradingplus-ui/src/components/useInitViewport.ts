import { useEffect } from 'react'
import type { Dispatch, MutableRefObject, RefObject, SetStateAction } from 'react'
import { viewportForWindow } from '@tradingplus/chart-engine'
import type { Bar, Viewport } from '@tradingplus/chart-engine'
import { useStore } from '../state/store'
import { lowerBound } from '../script/scriptIndicatorOverlays'

const INITIAL_VISIBLE_BARS = 300
// New chart: same px-per-bar as the time-axis double-click fit.
const INITIAL_FIT_BAR_PX = 8

/** The view as it was at an interval change of the open symbol. */
export interface IntervalSwitch {
  vp: Viewport
  from: number
  panned: boolean
  wall?: number
}

interface InitViewportDeps {
  bars: Bar[]
  displayBars: Bar[]
  baseBars: Bar[]
  timeframe: number
  initKeyRef: MutableRefObject<number | null>
  switchRef: MutableRefObject<IntervalSwitch | null>
  pendingRef: MutableRefObject<string | null>
  rawBarsRef: MutableRefObject<Bar[]>
  chartAreaRef: RefObject<HTMLDivElement | null>
  setViewport: Dispatch<SetStateAction<Viewport | null>>
  enableAutoFit: () => void
}

// Start zoomed into the most recent candles so the chart shows real candle
// bodies instead of a virtualized line drawn across the whole 100k-bar history.
// Only re-initialised on first load and when the timeframe changes: live ticks
// mutate `bars` every second and must never move or resize the user's view.
export function useInitViewport({
  bars,
  displayBars,
  baseBars,
  timeframe,
  initKeyRef,
  switchRef,
  pendingRef,
  rawBarsRef,
  chartAreaRef,
  setViewport,
  enableAutoFit
}: InitViewportDeps) {
  useEffect(() => {
    if (bars.length === 0) return
    if (initKeyRef.current === timeframe) return
    // the new interval's data is still loading: keep the switch until it is on screen
    if (switchRef.current && pendingRef.current) return
    initKeyRef.current = timeframe
    const sw = switchRef.current
    switchRef.current = null
    // always the live edge; the only exception is an interval change of the current symbol from a panned back view,
    // and only with the keep-left-edge setting on
    if (useStore.getState().keepLeftEdge && sw && sw.panned && sw.from !== timeframe) {
      const span = (sw.vp.right - sw.vp.left) * (timeframe / sw.from)
      // the candle of the new interval that holds the saved center candle's time
      const raw = rawBarsRef.current
      let mid = (sw.vp.left + sw.vp.right) / 2
      if (sw.wall !== undefined && raw.length > 0 && raw.length === baseBars.length) {
        const ct = baseBars[Math.min(lowerBound(raw, sw.wall), raw.length - 1)].time
        let di = lowerBound(displayBars, ct)
        if (displayBars[di]?.time !== ct) di--
        mid = displayBars[Math.max(0, di)].time
      }
      setViewport(viewportForWindow(displayBars, mid - span / 2, mid + span / 2))
      return
    }
    const n = displayBars.length
    const lastTime = bars[bars.length - 1].time
    const step = n > 1 ? displayBars[n - 1].time - displayBars[n - 2].time : timeframe || 60
    const width = chartAreaRef.current?.clientWidth || window.innerWidth
    // New chart (first load / timeframe change): fit INITIAL_FIT_BAR_PX per bar across the chart width
    // with the newest bar at the right margin, and price auto-fit on.
    enableAutoFit()
    if (step > 0 && width > 0) {
      const span = (width / INITIAL_FIT_BAR_PX) * step
      const keep = Math.min(
        0.99,
        Math.max(0.5, 1 - useStore.getState().canvasSettings.marginRight / 100)
      )
      const left = lastTime - span * keep
      setViewport(viewportForWindow(displayBars, left, left + span))
      return
    }
    const firstTime = bars[Math.max(0, bars.length - INITIAL_VISIBLE_BARS)].time
    // Leave the right margin (% of the window) empty to the right of the last candle.
    const m = Math.min(0.5, Math.max(0, useStore.getState().canvasSettings.marginRight / 100))
    const right = firstTime + (lastTime - firstTime) / (1 - m)
    setViewport(viewportForWindow(displayBars, firstTime, right))
  }, [bars, timeframe])
}
