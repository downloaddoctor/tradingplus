import { COLOR } from '../state/tokens'
import type { Bar, OverlaySpec } from '@tradingplus/chart-engine'
import { DEFAULT_CHART_ID } from '../state/chartId'
import { clipRuns, runOverlay, runsFor } from '../chart/overlayRuns'
import type { ScriptIndicator, ScriptIndResult } from '../state/store'

export function lowerBound(bars: Bar[], t: number): number {
  let lo = 0
  let hi = bars.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (bars[mid].time < t) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** First index whose wall-clock time (Bar.rt, else time) is >= rt. Script results are aligned with this, since gap-closed chart time shifts when the timeline changes. */
export function wallLowerBound(bars: Bar[], rt: number): number {
  let lo = 0
  let hi = bars.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if ((bars[mid].rt ?? bars[mid].time) < rt) lo = mid + 1
    else hi = mid
  }
  return lo
}

/**
 * Optional visible window: points outside [left, right] are skipped (one point of slack each side
 * so segments crossing the viewport edge still connect).
 */
export interface OverlayWindow {
  left: number
  right: number
}

/**
 * Overlays for chart-attached script indicators. Each indicator keeps its own last result, aligned
 * to the chart by the TIME of the first bar it ran on (not by bar count), so a new candle that
 * arrives before the next result lands never shifts the line.
 *
 * Full-length columns are cached per series identity (overlayRuns.ts); the window only selects
 * subarray views, so a pan step copies no points.
 */
export function scriptIndicatorOverlays(
  bars: Bar[],
  inds: ScriptIndicator[],
  results: Record<string, ScriptIndResult>,
  chartId: string,
  window?: OverlayWindow,
  dataKey?: string
): OverlaySpec[] {
  const out: OverlaySpec[] = []
  for (const ind of inds) {
    if ((ind.chartId ?? DEFAULT_CHART_ID) !== chartId) continue
    const r = results[ind.id]
    if (ind.hidden || !r || r.overlay === false || bars.length === 0) continue
    // Result computed for another timeframe/data set: never draw it (stale until re-run lands).
    if (dataKey !== undefined && r.dataKey !== undefined && r.dataKey !== dataKey) continue
    const offset = wallLowerBound(bars, r.firstTime)
    if (bars.length > 1) {
      ;(r.hlines ?? []).forEach((price, k) => {
        out.push({
          id: ind.id + ':h' + k,
          color: COLOR.warn,
          points: {
            time: Float64Array.of(bars[0].time, bars[bars.length - 1].time),
            value: Float64Array.of(price, price),
            length: 2
          },
          width: 1,
          dashed: true
        })
      })
    }
    r.series.forEach((ps, k) => {
      if (ps.values.length === 0) return
      const runs = runsFor(bars, offset, ps.values, ps.colors, ps.color)
      clipRuns(runs, window?.left ?? 0, window?.right, !!window).forEach((x, j) => {
        out.push(runOverlay(ind.id + ':' + k + '-' + j, x, ps))
      })
    })
  }
  return out
}
