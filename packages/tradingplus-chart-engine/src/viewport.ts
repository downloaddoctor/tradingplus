import { Bar, priceRangeIn, Viewport, visibleWindow } from './scale'

const AUTO_FIT_MAX_BARS = 200

// Fractions of the visible price range kept empty above/below the candles (set from UI settings).
let padTop = 0.1
let padBottom = 0.1

export function setViewportPadding(top: number, bottom: number) {
  if (Number.isFinite(top) && top >= 0) padTop = top
  if (Number.isFinite(bottom) && bottom >= 0) padBottom = bottom
}

/**
 * Auto-fit viewport: shows at most the last AUTO_FIT_MAX_BARS candles so the
 * chart stays readable instead of collapsing the whole history into one row.
 * Price range is computed from the visible window only, so every candle fits
 * inside the chart with standard padding.
 */
export function defaultViewport(bars: Bar[]): Viewport {
  if (bars.length === 0) {
    return { left: 0, right: 1, top: 1, bottom: 0 }
  }
  const start = Math.max(0, bars.length - AUTO_FIT_MAX_BARS)
  const first = bars[start]
  const last = bars[bars.length - 1]
  return viewportForWindow(bars, first.time, last.time)
}

export function viewportForWindow(bars: Bar[], left: number, right: number): Viewport {
  if (bars.length === 0) {
    return { left, right, top: 1, bottom: 0 }
  }
  const { start, end } = visibleWindow(bars, left, right)
  const { min, max } = priceRangeIn(bars, start, end)
  const range = max - min
  const bottomPrice = Math.max(min - (range * padBottom || 1), 0.01)
  const topPrice = max + (range * padTop || 1)
  return {
    left,
    right,
    top: topPrice,
    bottom: bottomPrice
  }
}

export function panViewport(vp: Viewport, dt: number): Viewport {
  return {
    left: vp.left + dt,
    right: vp.right + dt,
    top: vp.top,
    bottom: vp.bottom
  }
}

export function panPriceViewport(vp: Viewport, deltaPrice: number): Viewport {
  // the chart never goes below price 0
  const delta = Math.max(deltaPrice, -vp.bottom)
  return {
    ...vp,
    top: vp.top + delta,
    bottom: vp.bottom + delta
  }
}

export function zoomPriceViewport(vp: Viewport, anchorPrice: number, factor: number): Viewport {
  const span = vp.top - vp.bottom || 1
  const newSpan = Math.max(span / 10000, span * factor)
  const ratio = (anchorPrice - vp.bottom) / span
  const bottom = Math.max(0, anchorPrice - newSpan * ratio)
  return { ...vp, bottom, top: bottom + newSpan }
}

export function zoomViewport(vp: Viewport, anchorTime: number, factor: number): Viewport {
  const span = vp.right - vp.left
  // Never zoom in past ~10 minutes (≈10 one-minute bars) so candles stay on screen and
  // float precision never breaks the grid.
  const newSpan = Math.max(Math.min(span, 600), span / 1000, span * factor)
  const ratio = (anchorTime - vp.left) / span
  const left = anchorTime - newSpan * ratio
  return { left, right: left + newSpan, top: vp.top, bottom: vp.bottom }
}
