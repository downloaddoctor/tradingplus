import type { Bar } from '@tradingplus/chart-engine'

/** First index in `items` (sorted by `.bar`) whose bar >= idx. */
export function firstBarAtLeast(items: ArrayLike<{ bar: number }>, idx: number): number {
  let lo = 0
  let hi = items.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (items[mid].bar < idx) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** First bar index whose time >= t. */
export function firstBarTime(bars: Bar[], t: number): number {
  let lo = 0
  let hi = bars.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (bars[mid].time < t) lo = mid + 1
    else hi = mid
  }
  return lo
}
