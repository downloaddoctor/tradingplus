import type { Bar } from './types'

export interface GapReport {
  step: number
  gaps: number
  missingBars: number
  largest: { from: number; to: number } | null
}

// Removes gaps: every spacing larger than 1.5x the median step becomes one step, later bars shift back.
// Idempotent. Shifted bars keep their wall-clock time in `rt` (used for labels, ticks and aggregation).
export function closeGaps(bars: Bar[]): Bar[] {
  const { step, gaps } = detectGaps(bars)
  if (gaps === 0 || !(step > 0)) return bars
  const out: Bar[] = new Array(bars.length)
  let shift = 0
  out[0] = bars[0]
  for (let i = 1; i < bars.length; i++) {
    const d = bars[i].time - bars[i - 1].time
    if (d > step * 1.5) shift += d - step
    const b = bars[i]
    // Fixed-shape literal (monomorphic, faster than spread). Raw bars stay untouched for export; only shifted bars are cloned.
    out[i] =
      shift === 0
        ? b
        : b.volume === undefined
          ? {
              time: b.time - shift,
              open: b.open,
              high: b.high,
              low: b.low,
              close: b.close,
              rt: b.time
            }
          : {
              time: b.time - shift,
              open: b.open,
              high: b.high,
              low: b.low,
              close: b.close,
              volume: b.volume,
              rt: b.time
            }
  }
  return out
}

// below this the median step can still move with a new bar, and a full pass is cheap anyway
const INCREMENTAL_MIN = 1000

// next array → the array it was patched from. At most one link is kept per series, so old arrays can be collected.
const patched = new WeakMap<Bar[], Bar[]>()

// Declares that `next` holds the same bar objects as `prev` below prev's last index, so the closer need not compare them.
export function markTailPatch(prev: Bar[], next: Bar[]): Bar[] {
  patched.delete(prev)
  patched.set(next, prev)
  return next
}

// closeGaps for a live series: when only the last bar changed or bars were appended, the closed prefix is
// reused (same objects, so downstream tail caches keep working) and only the tail is shifted.
export function createGapCloser(): (bars: Bar[]) => Bar[] {
  let raw: Bar[] = []
  let out: Bar[] = []
  let step = 0
  const tailStart = (bars: Bar[]): number => {
    const from = raw.length - 1
    if (from < INCREMENTAL_MIN || bars.length < raw.length || !(step > 0)) return -1
    if (patched.get(bars) === raw) return from
    for (let i = 0; i < from; i++) if (bars[i] !== raw[i]) return -1
    return from
  }
  return (bars) => {
    const from = tailStart(bars)
    // gapless series (24/7 markets) stay uncopied, as with closeGaps
    let gapless = from >= 0 && out === raw
    for (let i = from; gapless && i < bars.length; i++)
      gapless = bars[i].time - bars[i - 1].time <= step * 1.5
    if (from < 0) {
      step = detectGaps(bars).step
      out = closeGaps(bars)
    } else if (gapless) {
      out = bars
    } else {
      const tail: Bar[] = []
      let shift = raw[from - 1].time - out[from - 1].time
      for (let i = from; i < bars.length; i++) {
        const b = bars[i]
        const d = b.time - bars[i - 1].time
        if (d > step * 1.5) shift += d - step
        tail.push(shift === 0 ? b : { ...b, time: b.time - shift, rt: b.time })
      }
      // one exact-size copy: pushing onto a sliced array would reallocate and copy it a second time
      if (bars.length === out.length) {
        const next = out.slice()
        next[from] = tail[0]
        out = next
      } else out = out.slice(0, from).concat(tail)
    }
    raw = bars
    return out
  }
}

// Median spacing between bars; a gap is a spacing larger than 1.5x the median.
export function detectGaps(bars: Bar[]): GapReport {
  if (bars.length < 3) return { step: 0, gaps: 0, missingBars: 0, largest: null }
  const d = new Float64Array(bars.length - 1)
  for (let i = 1; i < bars.length; i++) d[i - 1] = bars[i].time - bars[i - 1].time
  const step = new Float64Array(d).sort()[d.length >> 1]
  if (!(step > 0)) return { step: 0, gaps: 0, missingBars: 0, largest: null }
  let gaps = 0
  let missing = 0
  let largest: GapReport['largest'] = null
  let largestSpan = 0
  for (let i = 0; i < d.length; i++) {
    if (d[i] > step * 1.5) {
      gaps++
      missing += Math.round(d[i] / step) - 1
      if (d[i] > largestSpan) {
        largestSpan = d[i]
        largest = { from: bars[i].time, to: bars[i + 1].time }
      }
    }
  }
  return { step, gaps, missingBars: missing, largest }
}
