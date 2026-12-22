import type { Bar } from '@tradingplus/chart-engine'

// Replay feed: the full series (every timeframe bar of the whole data)
// is built once; a replay step only slices that prefix and rebuilds the single forming bar from
// the few 1m bars of its bucket. No per-step re-aggregation of the history, same as a live tick.

// Spacing of the base bars in seconds: 60 on 1m data, the native step (300, 900, 3600...) on other intervals,
// because those load as their own bars. Gap closing keeps the times evenly spaced, the minimum ignores a seam.
export function replayStep(base: Bar[]): number {
  let step = Infinity
  for (let i = Math.max(1, base.length - 20); i < base.length; i++) {
    const d = base[i].time - base[i - 1].time
    if (d > 0 && d < step) step = d
  }
  return Number.isFinite(step) ? step : 60
}

// Number of base bars shown at replay time `t` (at least 2).
export function replayCount(base: Bar[], t: number): number {
  let lo = 0
  let hi = base.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (base[mid].time <= t) lo = mid + 1
    else hi = mid
  }
  return Math.max(lo, 2)
}

export interface ReplayCut {
  bars: Bar[]
  // index of the forming bar in `bars` (always the last one)
  k: number
  // the forming bar (raw)
  partial: Bar
}

// `full` is the aggregated series of the whole data: `base` itself at 1m, or aggregateBars(base).
export function replayCut(base: Bar[], full: Bar[], tf: number, count: number): ReplayCut {
  const n = Math.min(count, base.length)
  const last = base[n - 1]
  if (full === base || tf <= 60) {
    return { bars: base.slice(0, n), k: n - 1, partial: last }
  }
  const bucket = Math.floor(last.time / tf) * tf
  let lo = 0
  let hi = full.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (full[mid].time < bucket) lo = mid + 1
    else hi = mid
  }
  const k = lo
  let s = n - 1
  while (s > 0 && base[s - 1].time >= bucket) s--
  const f = base[s]
  const p: Bar = {
    time: bucket,
    open: f.open,
    high: f.high,
    low: f.low,
    close: f.close,
    volume: f.volume
  }
  for (let i = s + 1; i < n; i++) {
    const b = base[i]
    if (b.high > p.high) p.high = b.high
    if (b.low < p.low) p.low = b.low
    p.close = b.close
    p.volume = (p.volume ?? 0) + (b.volume ?? 0)
  }
  const bars = full.slice(0, k)
  bars.push(p)
  return { bars, k, partial: p }
}
