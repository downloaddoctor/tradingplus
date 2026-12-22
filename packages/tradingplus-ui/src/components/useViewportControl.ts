import { useCallback, useRef, useState } from 'react'
import type { Dispatch, MutableRefObject, RefObject, SetStateAction } from 'react'
import { priceRangeIn, viewportForWindow, visibleWindow } from '@tradingplus/chart-engine'
import type { Bar, Viewport } from '@tradingplus/chart-engine'
import { clampViewportToBars } from '../chart/viewportMath'
import type { Remote } from '../bars/remoteData'
import { HISTORY_MAX_BARS } from './useOlderHistory'

interface ViewportControlDeps {
  setViewport: Dispatch<SetStateAction<Viewport | null>>
  displayBars: Bar[]
  timeframe: number
  chartAreaRef: RefObject<HTMLDivElement | null>
  viewportRef: MutableRefObject<Viewport | null>
  barsRef: MutableRefObject<Bar[]>
  displayBarsRef: MutableRefObject<Bar[]>
  baseRef: MutableRefObject<Bar[]>
  remoteRef: MutableRefObject<Remote | null>
  pendingLastShiftRef: MutableRefObject<{ bars: Bar[]; d: number } | null>
}

/** Viewport changes: clamping, sticky price auto-fit and the double-click fits. */
export function useViewportControl({
  setViewport,
  displayBars,
  timeframe,
  chartAreaRef,
  viewportRef,
  barsRef,
  displayBarsRef,
  baseRef,
  remoteRef,
  pendingLastShiftRef
}: ViewportControlDeps) {
  const [priceAutoFit, setPriceAutoFit] = useState(false)
  const priceAutoFitRef = useRef(false)
  const clampViewport = useCallback((vp: Viewport): Viewport => {
    const b = barsRef.current
    // old bars still in barsRef (identity check, so it stops applying the moment the new bars render)
    const pend = pendingLastShiftRef.current
    const rem = remoteRef.current
    // while older history can still load, at most 20% of the window stays empty left of the first candle
    const waiting = rem !== null && !rem.done && baseRef.current.length < HISTORY_MAX_BARS
    return clampViewportToBars(vp, b, pend && pend.bars === b ? pend.d : 0, waiting)
  }, [])

  const onViewport = useCallback(
    (vp: Viewport, opts?: { priceShift?: number }) => {
      if (barsRef.current.length === 0) {
        setViewport(vp)
        return
      }
      const clamped = clampViewport(vp)
      const cur = viewportRef.current
      // Sticky price auto-fit: while active, a pure time pan (top/bottom
      // unchanged, e.g. arrow keys) re-fits the price range to the newly
      // visible candles. Manual price gestures change top/bottom and land
      // here with auto-fit already released by onManualStart.
      if (priceAutoFitRef.current && cur) {
        const refit = () =>
          setViewport(viewportForWindow(displayBarsRef.current, clamped.left, clamped.right))
        const shift = opts?.priceShift
        if (shift !== undefined) {
          // Grab-drag: judge the cumulative vertical offset against the auto-fit range of the NEW
          // time window. AUTO stays on (and keeps re-fitting) until the visible highest high or
          // lowest low would touch or leave the view; then it is released at that exact position.
          const bs = displayBarsRef.current
          const fit = viewportForWindow(bs, clamped.left, clamped.right)
          // the chart never goes below price 0
          const down = Math.max(shift, -fit.bottom)
          const cand = { ...fit, top: fit.top + down, bottom: fit.bottom + down }
          const { start, end } = visibleWindow(bs, clamped.left, clamped.right)
          if (start >= end) {
            setViewport(fit)
            return
          }
          const { min, max } = priceRangeIn(bs, start, end)
          if (max < cand.top && min > cand.bottom) {
            setViewport(fit)
            return
          }
          priceAutoFitRef.current = false
          setPriceAutoFit(false)
          setViewport(cand)
          return
        }
        if (
          Math.abs(clamped.top - cur.top) < 1e-9 &&
          Math.abs(clamped.bottom - cur.bottom) < 1e-9
        ) {
          refit()
          return
        }
        priceAutoFitRef.current = false
        setPriceAutoFit(false)
      }
      setViewport(clamped)
    },
    [clampViewport]
  )

  const enableAutoFit = useCallback(() => {
    priceAutoFitRef.current = true
    setPriceAutoFit(true)
  }, [])

  const disableAutoFit = useCallback(() => {
    priceAutoFitRef.current = false
    setPriceAutoFit(false)
  }, [])

  // Double-click auto-fit (per-axis, independent):
  // - Price axis: always re-fit the price range to the visible candles'
  //   highest high / lowest low, padded on top and bottom, so both stay in
  //   view with breathing room. Never changes the time window.
  // - Time axis: resize the window so each bar gets FIT_BAR_PX whole pixels (body + gap),
  //   filling the chart width with as many bars as fit; the newest bar sits at the right margin.
  // Time-axis double-click: exact integer px per bar (body + small gap) so candles stay crisp.
  const FIT_BAR_PX = 5.75

  const onFitPrice = useCallback(() => {
    const viewport = viewportRef.current
    if (!viewport || displayBars.length === 0) return
    const { start, end } = visibleWindow(displayBars, viewport.left, viewport.right)
    if (start >= end) return
    setViewport(viewportForWindow(displayBars, viewport.left, viewport.right))
    priceAutoFitRef.current = true
    setPriceAutoFit(true)
  }, [displayBars])

  const onFitTime = useCallback(
    (xFrac = 1) => {
      const viewport = viewportRef.current
      if (!viewport || displayBars.length === 0) return
      const { start, end } = visibleWindow(displayBars, viewport.left, viewport.right)
      if (start >= end) return
      const n = displayBars.length
      const step = n > 1 ? displayBars[n - 1].time - displayBars[n - 2].time : timeframe || 60
      if (!(step > 0)) return
      const width = chartAreaRef.current?.clientWidth || window.innerWidth
      const span = (width / FIT_BAR_PX) * step
      // The double-clicked time becomes the centre of the new view.
      const clickT = viewport.left + xFrac * (viewport.right - viewport.left)
      const left = clickT - span / 2
      onViewport({ ...viewport, left, right: left + span })
    },
    [displayBars, timeframe, onViewport]
  )
  return {
    priceAutoFit,
    priceAutoFitRef,
    onViewport,
    enableAutoFit,
    disableAutoFit,
    onFitPrice,
    onFitTime
  }
}
