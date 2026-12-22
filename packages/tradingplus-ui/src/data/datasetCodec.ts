import type { Bar } from '@tradingplus/data-adapters'

// Chunk encodings of the dataset store: raw = Float64 rows [t,o,h,l,c,v]; delta (lossless) = Float64
// header [n, baseTime], Int32 time deltas (padded to 8 bytes), then Float64 columns o/h/l/c/v.
export const COLS = 6
const HEAD = 16

export function pack(bars: Bar[], from = 0, to = bars.length): Float64Array<ArrayBuffer> {
  const a = new Float64Array(new ArrayBuffer((to - from) * COLS * 8))
  for (let i = from; i < to; i++) {
    const b = bars[i]
    const o = (i - from) * COLS
    a[o] = b.time
    a[o + 1] = b.open
    a[o + 2] = b.high
    a[o + 3] = b.low
    a[o + 4] = b.close
    a[o + 5] = b.volume ?? 0
  }
  return a
}

export function unpack(a: Float64Array): Bar[] {
  const n = Math.floor(a.length / COLS)
  const out: Bar[] = new Array(n)
  for (let k = 0, i = 0; k < n; k++, i += COLS) {
    out[k] = {
      time: a[i],
      open: a[i + 1],
      high: a[i + 2],
      low: a[i + 3],
      close: a[i + 4],
      volume: a[i + 5]
    }
  }
  return out
}

// True when bars[from..to) can use the delta encoding losslessly (integer times, int32 deltas).
export function canEncode(bars: Bar[], from: number, to: number): boolean {
  for (let i = from; i < to; i++) {
    const t = bars[i].time
    if (!Number.isInteger(t)) return false
    if (i > from) {
      const d = t - bars[i - 1].time
      if (d < -2147483648 || d > 2147483647) return false
    }
  }
  return true
}

export function packDelta(bars: Bar[], from: number, to: number): ArrayBuffer {
  const n = to - from
  const deltaBytes = Math.ceil(n / 2) * 8
  const buf = new ArrayBuffer(HEAD + deltaBytes + n * 5 * 8)
  const head = new Float64Array(buf, 0, 2)
  head[0] = n
  head[1] = n > 0 ? bars[from].time : 0
  const dt = new Int32Array(buf, HEAD, n)
  const cols = new Float64Array(buf, HEAD + deltaBytes, n * 5)
  for (let i = 0; i < n; i++) {
    const b = bars[from + i]
    dt[i] = i === 0 ? 0 : b.time - bars[from + i - 1].time
    cols[i] = b.open
    cols[n + i] = b.high
    cols[2 * n + i] = b.low
    cols[3 * n + i] = b.close
    cols[4 * n + i] = b.volume ?? 0
  }
  return buf
}

export function unpackDelta(buf: ArrayBuffer): Bar[] {
  const head = new Float64Array(buf, 0, 2)
  const n = head[0]
  const deltaBytes = Math.ceil(n / 2) * 8
  const dt = new Int32Array(buf, HEAD, n)
  const cols = new Float64Array(buf, HEAD + deltaBytes, n * 5)
  const out: Bar[] = new Array(n)
  let t = head[1]
  for (let i = 0; i < n; i++) {
    t += dt[i]
    out[i] = {
      time: t,
      open: cols[i],
      high: cols[n + i],
      low: cols[2 * n + i],
      close: cols[3 * n + i],
      volume: cols[4 * n + i]
    }
  }
  return out
}
