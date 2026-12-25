import { COLOR } from '../state/tokens'
import type { Bar, OverlaySpec, SeriesPoint } from '@tradingplus/chart-engine'
import type { IndicatorConfig } from '../state/store'
import { BoundedMap } from '@tradingplus/data-adapters'

/**
 * Built-in indicators, computed incrementally and independently per indicator id.
 * Each indicator keeps its own recursive state after the last CLOSED bar. An update only
 * advances that state over newly closed bars and evaluates the forming (last) bar from a copy
 * of the state, so a live tick costs O(1) per indicator instead of re-running the history.
 * The cache resets when the config, the first bar, or the already-closed history changes
 * (timeframe switch, older history prepended, replay stepping back, chart-type change).
 * Note: all overlays share the main price axis (no separate sub-pane yet).
 */
type St = Record<string, number>
type Vals = Record<string, number | undefined>
interface Stepper {
  init: St
  step: (s: St, bars: Bar[], i: number) => { s: St; v: Vals }
}

const emaStep = (sum: number, prev: number, close: number, i: number, period: number) => {
  if (period <= 0 || i < period - 1) {
    return { sum: period > 0 ? sum + close : sum, prev, v: undefined as number | undefined }
  }
  if (i === period - 1) {
    const p = (sum + close) / period
    return { sum: sum + close, prev: p, v: p }
  }
  const k = 2 / (period + 1)
  const p = close * k + prev * (1 - k)
  return { sum, prev: p, v: p }
}

function stepperFor(ind: IndicatorConfig): Stepper {
  const P = ind.params
  switch (ind.type) {
    case 'volume':
      // drawn by the renderer's volume pane; no series of its own
      return { init: {}, step: (s) => ({ s, v: {} }) }
    case 'sma': {
      const p = P.period ?? 20
      return {
        init: { sum: 0 },
        step: (s, bars, i) => {
          const sum = s.sum + bars[i].close - (i >= p ? bars[i - p].close : 0)
          return { s: { sum }, v: { main: p > 0 && i >= p - 1 ? sum / p : undefined } }
        }
      }
    }
    case 'ema': {
      const p = P.period ?? 20
      return {
        init: { sum: 0, prev: 0 },
        step: (s, bars, i) => {
          const r = emaStep(s.sum, s.prev, bars[i].close, i, p)
          return { s: { sum: r.sum, prev: r.prev }, v: { main: r.v } }
        }
      }
    }
    case 'rsi': {
      const p = P.period ?? 14
      const calc = (g: number, l: number) => (l === 0 ? 100 : 100 - 100 / (1 + g / l))
      return {
        init: { g: 0, l: 0 },
        step: (s, bars, i) => {
          if (p <= 0 || i === 0) return { s, v: {} }
          const ch = bars[i].close - bars[i - 1].close
          const gain = ch > 0 ? ch : 0
          const loss = ch < 0 ? -ch : 0
          if (i < p) return { s: { g: s.g + gain, l: s.l + loss }, v: {} }
          if (i === p) {
            const g = (s.g + gain) / p
            const l = (s.l + loss) / p
            return { s: { g, l }, v: { main: calc(g, l) } }
          }
          const g = (s.g * (p - 1) + gain) / p
          const l = (s.l * (p - 1) + loss) / p
          return { s: { g, l }, v: { main: calc(g, l) } }
        }
      }
    }
    case 'bollinger': {
      const p = P.period ?? 20
      const mult = P.mult ?? 2
      return {
        init: {},
        step: (s, bars, i) => {
          if (p <= 0 || i < p - 1) return { s, v: {} }
          let sum = 0
          for (let j = i - p + 1; j <= i; j++) sum += bars[j].close
          const avg = sum / p
          let variance = 0
          for (let j = i - p + 1; j <= i; j++) {
            const d = bars[j].close - avg
            variance += d * d
          }
          const sd = Math.sqrt(variance / p)
          return { s, v: { middle: avg, upper: avg + mult * sd, lower: avg - mult * sd } }
        }
      }
    }
    case 'macd': {
      const fast = P.fast ?? 12
      const slow = P.slow ?? 26
      const signal = P.signal ?? 9
      const ks = 2 / (signal + 1)
      return {
        init: { fs: 0, fp: 0, ss: 0, sp: 0, mN: 0, mSum: 0, sig: 0 },
        step: (s, bars, i) => {
          const c = bars[i].close
          const fe = emaStep(s.fs, s.fp, c, i, fast)
          const se = emaStep(s.ss, s.sp, c, i, slow)
          let { mN, mSum, sig } = s
          let m: number | undefined
          let sv: number | undefined
          if (fe.v !== undefined && se.v !== undefined) {
            m = fe.v - se.v
            mN++
            if (mN <= signal) {
              mSum += m
              if (mN === signal) {
                sig = mSum / signal
                sv = sig
              }
            } else {
              sig = m * ks + sig * (1 - ks)
              sv = sig
            }
          }
          return {
            s: { fs: fe.sum, fp: fe.prev, ss: se.sum, sp: se.prev, mN, mSum, sig },
            v: {
              macd: m,
              signal: sv,
              hist: m !== undefined && sv !== undefined ? m - sv : undefined
            }
          }
        }
      }
    }
  }
}

interface Entry {
  sig: string
  first: number
  c: number
  lastTime: number
  lastClose: number
  state: St
  pts: Record<string, SeriesPoint[]>
  // keys whose forming-bar point was pushed onto pts last call (popped before the next advance)
  tail?: string[]
}

// Bounded LRU (48 entries): get refreshes recency, set evicts the oldest, so long sessions cannot grow it.
const cache = new BoundedMap<string, Entry>(48)

/** Drop every indicator cache (dataset switch / chart teardown). */
export function clearIndicatorCaches(): void {
  cache.clear()
  seriesCache.clear()
}

/** Full (unclipped) series points per indicator, cached by bars-array identity so pans/zooms
 * that reuse the same bars skip the internal full-array clone in `series`. */
const seriesCache = new BoundedMap<string, { bars: Bar[]; pts: Record<string, SeriesPoint[]> }>(48)

function getSeriesPoints(
  key: string,
  ind: IndicatorConfig,
  bars: Bar[]
): Record<string, SeriesPoint[]> {
  const hit = seriesCache.get(key)
  if (hit && hit.bars === bars) return hit.pts
  const pts = series(key, ind, bars)
  seriesCache.set(key, { bars, pts })
  return pts
}

function series(key: string, ind: IndicatorConfig, bars: Bar[]): Record<string, SeriesPoint[]> {
  if (bars.length === 0) return {}
  const sp = stepperFor(ind)
  const sig = ind.type + JSON.stringify(ind.params)
  const closed = bars.length - 1
  let e = cache.get(key)
  if (e?.tail) {
    for (const k of e.tail) e.pts[k]?.pop()
    e.tail = undefined
  }
  const sigOk = !!e && e.sig === sig
  if (!sigOk) {
    e = { sig, first: bars[0].time, c: 0, lastTime: 0, lastClose: 0, state: sp.init, pts: {} }
  }
  // Fast resume: identical first bar AND the last committed bar still sits at the same
  // index. Any divergence (history prepended, truncated, or replaced) invalidates the
  // recursive state, because indicator state is a pure function of the WHOLE sequence:
  // resuming mid-way would silently skip bars and serve a partial/stale overlay. A full
  // recompute here is correct and happens at most once per history chunk prepend.
  if (!e) return {}
  const use = e
  const resumeOk =
    use.c === 0 ||
    (use.first === bars[0].time &&
      use.c - 1 < bars.length &&
      bars[use.c - 1].time === use.lastTime &&
      bars[use.c - 1].close === use.lastClose)
  if (!resumeOk) {
    e = { sig, first: bars[0].time, c: 0, lastTime: 0, lastClose: 0, state: sp.init, pts: {} }
  }
  const cur = e
  cur.first = bars[0].time
  // Advance committed state over newly closed bars only.
  for (let i = cur.c; i < closed; i++) {
    const r = sp.step(cur.state, bars, i)
    cur.state = r.s
    for (const k of Object.keys(r.v)) {
      const v = r.v[k]
      if (v !== undefined) (cur.pts[k] ??= []).push({ time: bars[i].time, value: v })
    }
    cur.c = i + 1
  }
  if (cur.c > 0) {
    cur.lastTime = bars[cur.c - 1].time
    cur.lastClose = bars[cur.c - 1].close
  }
  cache.set(key, cur)
  // Forming bar: evaluated from a copy of the committed state, never committed.
  const tail = sp.step(cur.state, bars, closed).v
  // No full-array clone per tick: the forming point is pushed onto the committed arrays and
  // popped at the start of the next call, so a live tick costs O(1) instead of O(bars).
  const out: Record<string, SeriesPoint[]> = {}
  const pushed: string[] = []
  for (const k of Object.keys(tail)) {
    const v = tail[k]
    if (v === undefined) continue
    ;(cur.pts[k] ??= []).push({ time: bars[closed].time, value: v })
    pushed.push(k)
  }
  cur.tail = pushed
  for (const k of Object.keys(cur.pts)) out[k] = cur.pts[k]
  return out
}

export interface IndicatorWindow {
  left: number
  right: number
}

/** Slice a SeriesPoint[] to only those inside the visible window (with 1-point seeds on each side). */
function clipToWindow(pts: SeriesPoint[], win: IndicatorWindow | undefined): OverlaySpec['points'] {
  let start = 0
  let end = pts.length
  if (win && pts.length > 0) {
    let lo = 0
    let hi = pts.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (pts[mid].time < win.left) lo = mid + 1
      else hi = mid
    }
    start = Math.max(0, lo - 1)
    lo = 0
    hi = pts.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (pts[mid].time <= win.right) lo = mid + 1
      else hi = mid
    }
    end = Math.min(pts.length, lo + 1)
  }
  const n = Math.max(0, end - start)
  const time = new Float64Array(n)
  const value = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    time[i] = pts[start + i].time
    value[i] = pts[start + i].value
  }
  return { time, value, length: n }
}

export function computeIndicatorOverlays(
  bars: Bar[],
  indicators: IndicatorConfig[],
  chartId: string,
  window?: IndicatorWindow
): OverlaySpec[] {
  const out: OverlaySpec[] = []
  // Cache keys are chartId|indicatorId, so charts never share or evict each other's state.
  const prefix = chartId + '|'
  const live = new Set(indicators.map((i) => prefix + i.id))
  for (const id of cache.keys()) if (id.startsWith(prefix) && !live.has(id)) cache.delete(id)
  for (const id of seriesCache.keys())
    if (id.startsWith(prefix) && !live.has(id)) seriesCache.delete(id)
  for (const ind of indicators) {
    if (ind.type === 'volume') continue
    const s = getSeriesPoints(prefix + ind.id, ind, bars)
    switch (ind.type) {
      case 'sma':
      case 'ema':
        out.push({ id: ind.id, color: ind.color, points: clipToWindow(s.main ?? [], window) })
        break
      case 'rsi':
        out.push({
          id: ind.id,
          color: ind.color,
          points: clipToWindow(s.main ?? [], window),
          width: 1.25
        })
        break
      case 'macd':
        out.push({
          id: ind.id + ':macd',
          color: COLOR.accent,
          points: clipToWindow(s.macd ?? [], window)
        })
        out.push({
          id: ind.id + ':signal',
          color: COLOR.warn,
          points: clipToWindow(s.signal ?? [], window)
        })
        out.push({
          id: ind.id + ':hist',
          color: COLOR.up,
          points: clipToWindow(s.hist ?? [], window),
          dashed: true,
          width: 1
        })
        break
      case 'bollinger':
        out.push({
          id: ind.id + ':upper',
          color: ind.color,
          points: clipToWindow(s.upper ?? [], window),
          dashed: true
        })
        out.push({
          id: ind.id + ':middle',
          color: ind.color,
          points: clipToWindow(s.middle ?? [], window)
        })
        out.push({
          id: ind.id + ':lower',
          color: ind.color,
          points: clipToWindow(s.lower ?? [], window),
          dashed: true
        })
        break
    }
  }
  return out
}
