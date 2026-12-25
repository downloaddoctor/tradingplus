import type { Bar } from '@tradingplus/chart-engine'

/** Flat candle columns for the script engine and backtester (same shape as SeriesData in plusscript-lang). */
export interface BarSeries {
  time: Float64Array
  open: Float64Array
  high: Float64Array
  low: Float64Array
  close: Float64Array
  volume: Float64Array
}

/** Columns of bars[from, to) in wall-clock time (rt ?? time); one typed array per column, no intermediate copies. */
export function toSeriesData(bars: Bar[], from = 0, to = bars.length): BarSeries {
  const lo = Math.max(0, from)
  const n = Math.max(0, Math.min(to, bars.length) - lo)
  const out: BarSeries = {
    time: new Float64Array(n),
    open: new Float64Array(n),
    high: new Float64Array(n),
    low: new Float64Array(n),
    close: new Float64Array(n),
    volume: new Float64Array(n)
  }
  for (let i = 0; i < n; i++) {
    const b = bars[lo + i]
    out.time[i] = b.rt ?? b.time
    out.open[i] = b.open
    out.high[i] = b.high
    out.low[i] = b.low
    out.close[i] = b.close
    out.volume[i] = b.volume ?? 0
  }
  return out
}
