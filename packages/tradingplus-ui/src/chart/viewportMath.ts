import type { Bar, Viewport } from '@tradingplus/chart-engine'

// Pure viewport helpers extracted from App.tsx.

/**
 * Keeps a viewport inside the data. `shift` = closeGaps time shift of a pending older-chunk prepend that `bars` does
 * not reflect yet (both ends move by it). `waiting` = older history can still load, so up to 20% of the window may
 * stay empty left of the first candle.
 */
export function clampViewportToBars(
  vp: Viewport,
  bars: Bar[],
  shift: number,
  waiting: boolean
): Viewport {
  if (bars.length === 0) return vp
  const first = bars[0].time + shift
  const last = bars[bars.length - 1].time + shift
  // Zoom-out limit: never show more than ~2x the full data span (else all bars collapse
  // into one pixel column and axes overflow to NaN dates).
  // bar spacing from the unshifted bars: mixing in the shifted first would add the shift to the step
  const step0 = bars[1] ? bars[1].time - bars[0].time : 60
  const maxSpan = Math.max((last - first) * 2, step0 * 20)
  let span = vp.right - vp.left
  if (!Number.isFinite(span) || span <= 0) return vp
  if (span > maxSpan) {
    const mid = (vp.left + vp.right) / 2
    span = maxSpan
    vp = { ...vp, left: mid - span / 2, right: mid + span / 2 }
  }
  // Panning into the future is allowed until only the last candle remains at the left edge.
  // on a narrow plot (phone) 20% is too little to show the dino, so the empty room keeps at least 300px worth of time, so the 240px card fits left of the first candle
  const room = Math.max(span * 0.2, (span * 300) / Math.max(1, window.innerWidth))
  const minLeft = waiting ? first - room : first - span + step0
  const left = Math.min(Math.max(vp.left, minLeft), last)
  return { ...vp, left, right: left + span }
}

/**
 * closeGaps shifts every bar by the gaps before it, so prepending older bars moves all existing bars in chart time.
 * Returns the shift at the bar on the view's left edge (matched by wall-clock time), 0 when it cannot be found.
 */
export function timeShiftDelta(
  oldBars: Bar[],
  closed: Bar[],
  olderCount: number,
  left: number
): number {
  if (oldBars.length === 0 || closed.length === 0) return 0
  let lo = 0
  let hi = oldBars.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (oldBars[mid].time < left) lo = mid + 1
    else hi = mid
  }
  const ob = oldBars[lo]
  const real = ob.rt ?? ob.time
  let a = Math.min(olderCount, closed.length - 1)
  let b = closed.length - 1
  while (a < b) {
    const mid = (a + b) >> 1
    if ((closed[mid].rt ?? closed[mid].time) < real) a = mid + 1
    else b = mid
  }
  const nb = closed[a]
  return nb && (nb.rt ?? nb.time) === real ? nb.time - ob.time : 0
}
