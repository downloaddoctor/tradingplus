import type { Bar, OverlaySpec } from '@tradingplus/chart-engine'

export interface Run {
  color: string
  t: Float64Array
  v: Float64Array
}

interface Entry {
  key: string
  runs: Run[]
  offset: number
  color: string
  t0: number
  hc: boolean
}

// A stitched live reply (ScriptIndicatorRunners) tells which array it extends and from which index it can differ,
// so runsFor reuses the old colour runs below that index instead of rebuilding every point.
const tails = new WeakMap<object, { prev: object; from: number }>()

export function linkTail(values: object, prev: object, from: number): void {
  tails.set(values, { prev, from })
}

// One full-length columnar copy per series array (dies with the series). Window clipping is then
// a binary search plus subarray views, so a pan step allocates no point arrays.
const full = new WeakMap<object, Entry>()

/** Colour runs for a whole series, aligned to bars by index offset. Cached per values identity. */
export function runsFor(
  bars: Bar[],
  offset: number,
  values: ArrayLike<unknown>,
  colors: ArrayLike<string | undefined> | undefined,
  color: string
): Run[] {
  const n = values.length
  const key =
    offset +
    '|' +
    n +
    '|' +
    color +
    '|' +
    (bars[offset]?.time ?? 0) +
    '|' +
    (bars[offset + n - 1]?.time ?? 0) +
    '|' +
    (colors ? 'c' : '')
  const hit = full.get(values as unknown as object)
  if (hit && hit.key === key) return hit.runs
  const acc: { color: string; t: number[]; v: number[] }[] = []
  let start = 0
  const hint = tails.get(values as unknown as object)
  const pe = hint ? full.get(hint.prev) : undefined
  const t0 = bars[offset]?.time ?? 0
  const cut = hint ? bars[offset + hint.from]?.time : undefined
  if (
    hint &&
    pe &&
    cut !== undefined &&
    pe.offset === offset &&
    pe.color === color &&
    pe.t0 === t0 &&
    pe.hc === !!colors
  ) {
    start = hint.from
    for (const r of pe.runs) {
      let lo = 0
      let hi = r.t.length
      while (lo < hi) {
        const m = (lo + hi) >> 1
        if (r.t[m] < cut) lo = m + 1
        else hi = m
      }
      if (lo > 0)
        acc.push({
          color: r.color,
          t: Array.from(r.t.subarray(0, lo)),
          v: Array.from(r.v.subarray(0, lo))
        })
    }
  }
  for (let i = start; i < n; i++) {
    const v = values[i]
    const bar = bars[offset + i]
    if (!bar || typeof v !== 'number' || !Number.isFinite(v)) continue
    const col = colors?.[i] ?? color
    let run = acc[acc.length - 1]
    if (!run || run.color !== col) {
      run = { color: col, t: [], v: [] }
      acc.push(run)
    }
    run.t.push(bar.time)
    run.v.push(v)
  }
  const runs = acc.map((r) => ({
    color: r.color,
    t: Float64Array.from(r.t),
    v: Float64Array.from(r.v)
  }))
  full.set(values as unknown as object, { key, runs, offset, color, t0, hc: !!colors })
  return runs
}

/** Subarray views of each run inside [left, right], one point of slack each side. */
export function clipRuns(
  runs: Run[],
  left: number,
  right: number | undefined,
  win: boolean
): { color: string; t: Float64Array; v: Float64Array }[] {
  const out: { color: string; t: Float64Array; v: Float64Array }[] = []
  for (const r of runs) {
    let a = 0
    let b = r.t.length
    if (win && right !== undefined) {
      let lo = 0
      let hi = b
      while (lo < hi) {
        const m = (lo + hi) >> 1
        if (r.t[m] < left) lo = m + 1
        else hi = m
      }
      a = Math.max(0, lo - 1)
      lo = 0
      hi = b
      while (lo < hi) {
        const m = (lo + hi) >> 1
        if (r.t[m] <= right) lo = m + 1
        else hi = m
      }
      b = Math.min(b, lo + 1)
    }
    if (b <= a) continue
    out.push({ color: r.color, t: r.t.subarray(a, b), v: r.v.subarray(a, b) })
  }
  return out
}

export function runOverlay(
  id: string,
  r: { color: string; t: Float64Array; v: Float64Array },
  ps: { style?: string; width?: number; level?: number; size?: number; autoSize?: boolean }
): OverlaySpec {
  return {
    id,
    color: r.color,
    points: { time: r.t, value: r.v, length: r.t.length },
    style: ps.style,
    width: ps.width ?? 1.5,
    level: ps.level,
    size: ps.size,
    autoSize: ps.autoSize
  }
}
