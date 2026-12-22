import { useEffect } from 'react'
import type { Dispatch, MutableRefObject, SetStateAction } from 'react'
import { viewportForWindow } from '@tradingplus/chart-engine'
import type { Bar, Viewport } from '@tradingplus/chart-engine'

interface Deps {
  displayBars: Bar[]
  active: boolean
  replayActive: boolean
  timeframe: number
  marginRight: number
  marginBottom: number
  priceAutoFit: boolean
  priceAutoFitRef: MutableRefObject<boolean>
  setViewport: Dispatch<SetStateAction<Viewport | null>>
  enableAutoFit: () => void
}

// Live and replay follow: price AUTO turns on when either starts; the newest candle stays inside the window minus the right margin %,
// time pans when it crosses that line and price re-fits (top/bottom pad) to the visible candles only while AUTO is on.
export function useLiveFollow(d: Deps): void {
  const { displayBars, active, replayActive, timeframe, marginRight, marginBottom } = d
  const { priceAutoFit, priceAutoFitRef, setViewport, enableAutoFit } = d
  useEffect(() => {
    if (active || replayActive) enableAutoFit()
  }, [active, replayActive, enableAutoFit])

  useEffect(() => {
    if (!(active || replayActive) || displayBars.length === 0) return
    const lastT = displayBars[displayBars.length - 1].time
    const step = timeframe || 60
    setViewport((vp) => {
      if (!vp) return vp
      const span = vp.right - vp.left
      // Right margin is only maintained while price auto-fit (AUTO) is active.
      if (!priceAutoFitRef.current) return vp
      if (!(span > 0) || lastT > vp.right + step) return vp
      let left = vp.left
      const keep = Math.min(0.99, Math.max(0.5, 1 - marginRight / 100))
      if (lastT > vp.left + span * keep || lastT < vp.left) left = lastT - span * keep
      const next = viewportForWindow(displayBars, left, left + span)
      // a tick that changes nothing visible must keep the same object, so memo'd children skip the render
      if (
        next.left === vp.left &&
        next.right === vp.right &&
        next.top === vp.top &&
        next.bottom === vp.bottom
      )
        return vp
      return next
    })
  }, [displayBars, active, replayActive, timeframe, marginRight, marginBottom, priceAutoFit])
}
