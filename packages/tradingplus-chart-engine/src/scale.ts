import type { Bar } from '../../tradingplus-data-adapters/src/types'
export type { Bar }

export type ChartType = 'candles' | 'hollow' | 'bar' | 'line'

export type Timeframe = 60 | 300 | 900 | 3600 | 14400 | 86400

export interface Viewport {
  left: number
  right: number
  top: number
  bottom: number
}

export interface PriceRange {
  min: number
  max: number
}

export function priceRange(bars: Bar[]): PriceRange {
  if (bars.length === 0) return { min: 0, max: 1 }
  let min = Infinity
  let max = -Infinity
  for (const b of bars) {
    const hi = b.high
    const lo = b.low
    if (!Number.isFinite(hi) || !Number.isFinite(lo)) continue
    if (lo < min) min = lo
    if (hi > max) max = hi
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return { min: 0, max: 1 }
  }
  if (min === max) {
    return { min: min - 1, max: max + 1 }
  }
  return { min, max }
}

// Block min/max summaries (64 bars per block, 16 bytes per block): wide-window price fits scan
// ~visible/64 blocks instead of every bar. One cached entry; a new array identity that keeps the same
// prefix (live tick, append, replay step) reuses every block before the changed tail.
const BLOCK = 64
let blockCache: { bars: Bar[]; n: number; mins: Float64Array; maxs: Float64Array } | null = null
function blockSummary(bars: Bar[]) {
  const n = bars.length
  const c = blockCache
  if (c && c.bars === bars && c.n === n) return c
  const nb = Math.floor(n / BLOCK)
  const mins = new Float64Array(nb)
  const maxs = new Float64Array(nb)
  let from = 0
  if (c) {
    const m = Math.min(c.n, n)
    if (m >= 2 && bars[0] === c.bars[0] && bars[m - 2] === c.bars[m - 2]) {
      from = Math.min(Math.floor((m - 1) / BLOCK), c.mins.length, nb)
      mins.set(c.mins.subarray(0, from))
      maxs.set(c.maxs.subarray(0, from))
    }
  }
  for (let k = from; k < nb; k++) {
    let lo = Infinity
    let hi = -Infinity
    for (let i = k * BLOCK, e = i + BLOCK; i < e; i++) {
      const h = bars[i].high
      const l = bars[i].low
      if (!Number.isFinite(h) || !Number.isFinite(l)) continue
      if (l < lo) lo = l
      if (h > hi) hi = h
    }
    mins[k] = lo
    maxs[k] = hi
  }
  blockCache = { bars, n, mins, maxs }
  return blockCache
}

/** Price range of bars[start..end) with no array allocation; falls back to all bars when the window is empty. */
export function priceRangeIn(bars: Bar[], start: number, end: number): PriceRange {
  if (start >= end) return priceRange(bars)
  let min = Infinity
  let max = -Infinity
  const scan = (a: number, b: number) => {
    for (let i = a; i < b; i++) {
      const hi = bars[i].high
      const lo = bars[i].low
      if (!Number.isFinite(hi) || !Number.isFinite(lo)) continue
      if (lo < min) min = lo
      if (hi > max) max = hi
    }
  }
  if (end - start < BLOCK * 4) scan(start, end)
  else {
    const c = blockSummary(bars)
    const b0 = Math.ceil(start / BLOCK)
    const b1 = Math.floor(end / BLOCK)
    scan(start, b0 * BLOCK)
    for (let k = b0; k < b1; k++) {
      if (c.mins[k] < min) min = c.mins[k]
      if (c.maxs[k] > max) max = c.maxs[k]
    }
    scan(b1 * BLOCK, end)
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { min: 0, max: 1 }
  if (min === max) return { min: min - 1, max: max + 1 }
  return { min, max }
}

export function aggregateBars(bars: Bar[], interval: number): Bar[] {
  if (interval <= 0) return bars.slice()
  const out: Bar[] = []
  let cur: Bar | null = null
  let curBucket = -1
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]
    const real = b.rt ?? b.time
    const bucket = Math.floor(real / interval) * interval
    if (bucket !== curBucket) {
      if (cur) out.push(cur)
      cur = {
        time: b.time - (real - bucket),
        rt: b.rt === undefined ? undefined : bucket,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume
      }
      curBucket = bucket
    } else if (cur) {
      if (b.high > cur.high) cur.high = b.high
      if (b.low < cur.low) cur.low = b.low
      cur.close = b.close
      cur.volume = (cur.volume ?? 0) + (b.volume ?? 0)
    }
  }
  if (cur) out.push(cur)
  return out
}

/**
 * Incremental aggregate: `series` is aggregateBars(base) for the previous base. When only the bar at
 * `from` (the old forming bar) and later bars changed, re-aggregate just that tail and keep every
 * earlier aggregated bar object, so a live tick costs O(bars in one bucket) plus a pointer copy.
 */
export function aggregateTail(series: Bar[], base: Bar[], from: number, interval: number): Bar[] {
  if (interval <= 0 || from < 0 || from >= base.length) return aggregateBars(base, interval)
  const bucketOf = (b: Bar) => Math.floor((b.rt ?? b.time) / interval) * interval
  const bucket = bucketOf(base[from])
  let s = from
  while (s > 0 && bucketOf(base[s - 1]) === bucket) s--
  const tail = aggregateBars(base.slice(s), interval)
  if (tail.length === 0) return series
  const firstT = tail[0].time
  let k = series.length
  while (k > 0 && series[k - 1].time >= firstT) k--
  return series.slice(0, k).concat(tail)
}

export function visibleWindow(
  bars: Bar[],
  left: number,
  right: number
): { start: number; end: number } {
  const n = bars.length
  if (n === 0) return { start: 0, end: 0 }

  let lo = 0
  let hi = n
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (bars[mid].time < left) lo = mid + 1
    else hi = mid
  }
  const start = lo

  lo = 0
  hi = n
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (bars[mid].time <= right) lo = mid + 1
    else hi = mid
  }
  return { start, end: lo }
}

export function fractionPrice(vp: Viewport, frac: number): number {
  return vp.bottom + frac * (vp.top - vp.bottom)
}

export interface Projection {
  width: number
  height: number
  x: (t: number) => number
  y: (p: number) => number
}

/** Columnar point list: time[i]/value[i] for i < length (arrays may be over-allocated). */
export interface PointCols {
  time: ArrayLike<number>
  value: ArrayLike<number>
  length: number
}

/**
 * Translucent band in data space, drawn behind the candles by the renderer (script bgcolor and fill).
 * quads holds 6 numbers per quad: t1, t2, topAtT1, bottomAtT1, topAtT2, bottomAtT2; ±Infinity = full height.
 * Quads must be sorted by time so the renderer can binary-search the visible window.
 */
export interface ShadeSpec {
  /** '#rrggbb' */
  color: string
  alpha: number
  quads: number[]
}

export interface OverlaySpec {
  id?: string
  color: string
  points: PointCols
  width?: number
  dashed?: boolean
  style?: string
  level?: number
  size?: number
  autoSize?: boolean
}

/**
 * Marker radius in px. size=size.auto grows when zoomed out (thin candles) and shrinks
 * when zoomed in (clamped 6-15px). Fixed sizes shrink up to 40% on dense charts
 * (candle width < 3px) so zoomed-out markers do not merge into a blob.
 */
export function markerRadius(
  base: number,
  auto: boolean,
  candleWidth: number,
  grow = false
): number {
  const cw = Math.max(1, Math.min(240, candleWidth))
  // Hard caps: auto never exceeds 9px radius, default markers never exceed 6px,
  // however far you zoom in, so markers never cover the candles. (Now 6px / 9px.)
  if (auto) return Math.max(4, Math.min(9, 12 / cw))
  if (grow) {
    // Zoomed out (thin candles) shrink to ~60% so dense markers do not merge into a blob;
    // blend up to full size by ~6px candles, then track the body width.
    const blend = Math.min(1, (cw - 1) / 5)
    const small = Math.max(1.5, base * 0.4)
    const full = Math.min(6, Math.max(3.5, cw * 0.2)) * Math.max(0.6, base / 3.6)
    return small + (full - small) * blend
  }
  const dense = Math.min(1, (cw - 1) / 2)
  return Math.max(1.5, base * (0.6 + 0.4 * dense))
}

/**
 * Vertical px distance of a stacked marker from its anchor value. Arrow/triangle styles start
 * 1.4x radius away from the anchor (so they clear the candle instead of overlapping it), and
 * each further level adds 2.6x radius (one full marker height plus a gap).
 */
export function markerStackOffset(style: string | undefined, level: number, rad: number): number {
  const lvl = Math.max(1, Math.round(level))
  const directional = DIRECTIONAL_MARKER_STYLES.has(style)
  return (directional ? rad * 1.4 : 0) + (lvl - 1) * rad * 2.6
}

// Shared overlay-style sets: the same style strings drive the WebGL and Canvas2D renderers
// plus marker stacking, so keep the lists in one place.
export const DOT_STYLES: ReadonlySet<string | undefined> = new Set([
  'circles',
  'cross',
  'triangleup',
  'triangledown',
  'diamond',
  'arrowup',
  'arrowdown'
])

export const BAR_STYLES: ReadonlySet<string | undefined> = new Set(['histogram', 'columns'])

export const DIRECTIONAL_MARKER_STYLES: ReadonlySet<string | undefined> = new Set([
  'arrowup',
  'arrowdown',
  'triangleup',
  'triangledown'
])

/**
 * Min/max decimation for dense lines: with more than ~3 points per pixel column, keep only the
 * first/min/max/last point of each column. The drawn shape is identical on screen with far fewer
 * vertices, so zoomed-out indicators stay cheap to build and draw.
 */
export function decimatePoints(
  points: PointCols,
  left: number,
  right: number,
  widthPx: number
): PointCols {
  const n = points.length
  const cols = Math.max(1, Math.floor(widthPx))
  if (n <= cols * 3) return points
  const T = points.time
  const V = points.value
  const k = cols / (right - left || 1)
  let cap = Math.min(n, cols * 4 + 16)
  let ot = new Float64Array(cap)
  let ov = new Float64Array(cap)
  let m = 0
  const emit = (i: number) => {
    if (m === cap) {
      cap = Math.min(n, cap * 2)
      const nt = new Float64Array(cap)
      const nv = new Float64Array(cap)
      nt.set(ot)
      nv.set(ov)
      ot = nt
      ov = nv
    }
    ot[m] = T[i]
    ov[m] = V[i]
    m++
  }
  let bucket = Number.NaN
  let iFirst = 0
  let iMin = 0
  let iMax = 0
  let iLast = 0
  const flush = () => {
    let a = iFirst
    let b = iMin
    let c = iMax
    let d = iLast
    if (a > b) {
      const t = a
      a = b
      b = t
    }
    if (c > d) {
      const t = c
      c = d
      d = t
    }
    if (a > c) {
      const t = a
      a = c
      c = t
    }
    if (b > d) {
      const t = b
      b = d
      d = t
    }
    if (b > c) {
      const t = b
      b = c
      c = t
    }
    emit(a)
    if (b !== a) emit(b)
    if (c !== b) emit(c)
    if (d !== c) emit(d)
  }
  for (let i = 0; i < n; i++) {
    const b = Math.floor((T[i] - left) * k)
    if (b !== bucket) {
      if (i > 0) flush()
      bucket = b
      iFirst = iMin = iMax = iLast = i
    } else {
      iLast = i
      if (V[i] < V[iMin]) iMin = i
      if (V[i] > V[iMax]) iMax = i
    }
  }
  flush()
  return { time: ot, value: ov, length: m }
}

export function createProjection(width: number, height: number, vp: Viewport): Projection {
  const w = Math.max(1, width)
  const h = Math.max(1, height)
  const timeSpan = vp.right - vp.left || 1
  const priceSpan = vp.top - vp.bottom || 1
  return {
    width: w,
    height: h,
    x: (t) => ((t - vp.left) / timeSpan) * w,
    y: (p) => h - ((p - vp.bottom) / priceSpan) * h
  }
}

export let tzOffsetMin: number | null = null
/** null = browser local time; otherwise fixed UTC offset in minutes (e.g. 330 = UTC+5:30). */
export function setTimezoneOffset(min: number | null): void {
  tzOffsetMin = min
}
/** Date whose getUTC* fields equal wall-clock time in the selected timezone. */
function zoned(t: number): Date {
  if (tzOffsetMin === null) return new Date(t * 1000)
  return new Date((t + tzOffsetMin * 60) * 1000)
}

// Gap closing shifts bar times back; these segments (shifted start s, real-minus-shifted d) map shifted time to wall-clock time for labels and ticks.
const shifts: { s: number; d: number }[] = []
let shiftSource: Bar[] = []
export function setTimeShiftsFromBars(bars: Bar[]): void {
  // same history (the test aggCacheRef uses): only the old forming bar and later ones need a scan
  const n = shiftSource.length
  const from =
    n >= 2 && bars.length >= n && bars[0] === shiftSource[0] && bars[n - 2] === shiftSource[n - 2]
      ? n - 1
      : 0
  let k = from === 0 ? 0 : shifts.length
  while (k > 0 && shifts[k - 1].s > bars[from - 1].time) k--
  shifts.length = k
  for (let i = from; i < bars.length; i++) {
    const b = bars[i]
    const d = b.rt === undefined ? 0 : b.rt - b.time
    if (shifts.length === 0 ? d !== 0 : shifts[shifts.length - 1].d !== d)
      shifts.push({ s: b.time, d })
  }
  shiftSource = bars
}
export function realTime(t: number): number {
  if (shifts.length === 0) return t
  let lo = 0
  let hi = shifts.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (shifts[mid].s <= t) lo = mid + 1
    else hi = mid
  }
  return lo === 0 ? t : t + shifts[lo - 1].d
}
/** Inverse of realTime: the gap-closed chart time of a wall-clock time. */
export function chartTime(rt: number): number {
  if (shifts.length === 0) return rt
  let lo = 0
  let hi = shifts.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (shifts[mid].s + shifts[mid].d <= rt) lo = mid + 1
    else hi = mid
  }
  return lo === 0 ? rt : rt - shifts[lo - 1].d
}
export function formatTime(t: number): string {
  const d = new Date(realTime(t) * 1000)
  const pad = (x: number) => String(x).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function formatAxisTime(t: number, spanSeconds: number): string {
  const d = new Date(realTime(t) * 1000)
  const pad = (x: number) => String(x).padStart(2, '0')
  if (spanSeconds <= 4 * 3600) {
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`
  }
  if (spanSeconds <= 30 * 86400) {
    return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`
  }
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`
}

export interface CandleStyle {
  colorByPrev: boolean
  bodyOn: boolean
  bodyUp: string
  bodyDown: string
  wickOn: boolean
  wickUp: string
  wickDown: string
}

let pricePrecision: number | null = null
/** null = default (2 decimals); otherwise fixed number of decimals for price labels. */
export function setPricePrecision(n: number | null): void {
  pricePrecision = n
}

// Intl.NumberFormat construction is slow (toLocaleString builds one per call); cache per decimals.
const priceFormats = new Map<number, Intl.NumberFormat>()

export function formatPrice(p: number): string {
  const dec = pricePrecision ?? 2
  let f = priceFormats.get(dec)
  if (!f) {
    f = new Intl.NumberFormat('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec })
    priceFormats.set(dec, f)
  }
  return f.format(p)
}

export function niceStep(span: number, count: number): number {
  const raw = span / Math.max(1, count)
  if (raw <= 0) return 1
  const mag = Math.pow(10, Math.floor(Math.log10(raw)))
  const norm = raw / mag
  const nice = norm < 1.5 ? 1 : norm < 3.5 ? 2 : norm < 7.5 ? 5 : 10
  return nice * mag
}

export const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec'
]
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
// Accessors that read wall-clock fields in the selected timezone (local when none chosen).
export const fld = (t: number) => {
  const d = zoned(t)
  const u = tzOffsetMin !== null
  return {
    h: u ? d.getUTCHours() : d.getHours(),
    mi: u ? d.getUTCMinutes() : d.getMinutes(),
    mo: u ? d.getUTCMonth() : d.getMonth(),
    day: u ? d.getUTCDate() : d.getDate(),
    wd: u ? d.getUTCDay() : d.getDay(),
    y: u ? d.getUTCFullYear() : d.getFullYear()
  }
}

export const hm12 = (f: { h: number; mi: number }): string =>
  `${String(f.h % 12 || 12).padStart(2, '0')}:${String(f.mi).padStart(2, '0')} ${f.h < 12 ? 'AM' : 'PM'}`

/** Crosshair / hover label: 'Fri 05 Dec '26  14:30' (time omitted for day-aligned bars on wide spans). */
export function formatCrosshairTime(t: number, spanSeconds: number, barSeconds = 0): string {
  const f = fld(realTime(t))
  const pad = (x: number) => String(x).padStart(2, '0')
  const date = `${DAYS[f.wd]} ${pad(f.day)} ${MONTHS[f.mo]} '${String(f.y).slice(2)}`
  const midnight = f.h === 0 && f.mi === 0
  if (barSeconds >= 86400 || (midnight && spanSeconds > 2 * 86400)) return date
  return `${date}  ${hm12(f)}`
}

/** Options of one render call: the one definition for the engine and both backends. */
export interface RenderOptions {
  type?: ChartType
  grid?: { x: number[]; y: number[] }
  background?: string
  gridColor?: string
  hideGridX?: boolean
  /** clear to alpha 0 so a layer below the canvas shows through */
  transparent?: boolean
  hideGridY?: boolean
  showVolume?: boolean
  candle?: CandleStyle
  overlays?: OverlaySpec[]
  /** bands drawn first (behind grid and candles); shadesRev must change whenever shades change */
  shades?: ShadeSpec[]
  shadesRev?: number
}

/** Whole-pixel candle body width: about 80% of the bar spacing with a 1-2px gap, never hidden. The one rule of both backends. */
export function candleBodyWidth(
  bars: Bar[],
  start: number,
  end: number,
  vp: Viewport,
  widthPx: number
): number {
  const barStep =
    end - start > 1
      ? bars[start + 1].time - bars[start].time
      : bars.length > 1
        ? bars[1].time - bars[0].time
        : 60
  const spacingPx = (widthPx * barStep) / Math.max(1e-9, vp.right - vp.left)
  return Math.max(
    1,
    Math.min(
      240,
      spacingPx < 4
        ? Math.max(1, Math.floor(spacingPx) - 1)
        : Math.round(spacingPx) - (spacingPx < 8 ? 1 : Math.max(2, Math.round(spacingPx * 0.2)))
    )
  )
}
