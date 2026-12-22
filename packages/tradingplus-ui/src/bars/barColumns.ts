import type { Bar } from '@tradingplus/chart-engine'

export interface Columns {
  time: Float64Array
  open: Float64Array
  high: Float64Array
  low: Float64Array
  close: Float64Array
  volume: Float64Array
  first: number
}

interface Entry {
  cols: Columns
  n: number
}

const cache = new Map<string, Entry>()

function fill(c: Columns, i: number, b: Bar) {
  c.time[i] = b.time
  c.open[i] = b.open
  c.high[i] = b.high
  c.low[i] = b.low
  c.close[i] = b.close
  c.volume[i] = b.volume ?? 0
}

/**
 * Columnar copy of a chart's bars, shared by every indicator worker of that chart. While the
 * history is unchanged (same length, first bar and previous close) a tick patches only the last
 * element; otherwise the columns are rebuilt. Callers must read it synchronously (postMessage).
 */
// Shared memory when the page is cross-origin isolated (COOP/COEP added by sw.js): postMessage of a view then
// shares the buffer with the worker instead of copying it. Otherwise plain buffers (structured-clone copy).
const SHARED = typeof SharedArrayBuffer !== 'undefined' && globalThis.crossOriginIsolated === true
/** True when bar columns are SharedArrayBuffer-backed (cross-origin isolated); the UI shows a zap icon for it. */
export const SHARED_BUFFERS = SHARED
function f64(cap: number): Float64Array {
  return SHARED ? new Float64Array(new SharedArrayBuffer(cap * 8)) : new Float64Array(cap)
}

function newCols(cap: number, first: number): Columns {
  return {
    time: f64(cap),
    open: f64(cap),
    high: f64(cap),
    low: f64(cap),
    close: f64(cap),
    volume: f64(cap),
    first
  }
}

function growCols(c: Columns, cap: number): Columns {
  const n = newCols(cap, c.first)
  const used = c.time.length
  n.time.set(c.time.subarray(0, used))
  n.open.set(c.open.subarray(0, used))
  n.high.set(c.high.subarray(0, used))
  n.low.set(c.low.subarray(0, used))
  n.close.set(c.close.subarray(0, used))
  n.volume.set(c.volume.subarray(0, used))
  return n
}

/**
 * Columnar copy of a chart's bars, shared by every indicator worker of that chart. While the
 * history is unchanged (same length, first bar and previous close) a tick patches only the last
 * element. On a length INCREASE the backing Float64Arrays grow geometrically (double) and only
 * new bars are copied; only a full history replace (different first bar) triggers a rebuild.
 * Callers must read it synchronously (postMessage).
 */
export function columnsFor(chartId: string, bars: Bar[]): Columns {
  const n = bars.length
  const e = cache.get(chartId)
  if (
    e &&
    e.n === n &&
    n > 0 &&
    e.cols.first === bars[0].time &&
    (n < 2 ||
      (e.cols.time[n - 2] === bars[n - 2].time && e.cols.close[n - 2] === bars[n - 2].close))
  ) {
    fill(e.cols, n - 1, bars[n - 1])
    return e.cols
  }
  // Shrink (replay step back): same first bar and prefix intact, fewer bars. Patch the new last
  // element and keep the backing arrays; callers read only the first n entries.
  if (
    e &&
    n < e.n &&
    n > 0 &&
    e.cols.first === bars[0].time &&
    (n < 2 ||
      (e.cols.time[n - 2] === bars[n - 2].time && e.cols.close[n - 2] === bars[n - 2].close))
  ) {
    fill(e.cols, n - 1, bars[n - 1])
    // Release over-allocated capacity (e.g. after a switch to a higher timeframe).
    if (e.cols.time.length > Math.max(4096, n * 4)) {
      const c = newCols(Math.max(n, 1024), e.cols.first)
      c.time.set(e.cols.time.subarray(0, n))
      c.open.set(e.cols.open.subarray(0, n))
      c.high.set(e.cols.high.subarray(0, n))
      c.low.set(e.cols.low.subarray(0, n))
      c.close.set(e.cols.close.subarray(0, n))
      c.volume.set(e.cols.volume.subarray(0, n))
      cache.set(chartId, { cols: c, n })
      return c
    }
    cache.set(chartId, { cols: e.cols, n })
    return e.cols
  }
  // Incremental append: same first bar and previous entries intact, just more bars.
  if (
    e &&
    n > e.n &&
    n > 0 &&
    e.cols.first === bars[0].time &&
    (e.n < 2 ||
      (e.cols.time[e.n - 2] === bars[e.n - 2].time &&
        e.cols.close[e.n - 2] === bars[e.n - 2].close))
  ) {
    let cols = e.cols
    if (cols.time.length < n) {
      const cap = Math.max(n, Math.ceil(cols.time.length * 2))
      cols = growCols(cols, cap)
    }
    // from e.n - 1: the bar that was still forming last time may have got its final values with this append
    for (let i = Math.max(0, e.n - 1); i < n; i++) fill(cols, i, bars[i])
    // Keep the reported "first" in sync with the current bars.
    cols.first = bars[0].time
    cache.set(chartId, { cols, n })
    return cols
  }
  // Full rebuild (history replaced or prepended with different first bar).
  const cap = Math.max(n, 1024)
  const cols = newCols(cap, n > 0 ? bars[0].time : 0)
  for (let i = 0; i < n; i++) fill(cols, i, bars[i])
  cache.set(chartId, { cols, n })
  return cols
}

export function disposeColumns(chartId: string) {
  cache.delete(chartId)
}
