import { fld, hm12, MONTHS, realTime, tzOffsetMin } from './scale'
import type { Bar } from './scale'

export interface AxisTick {
  t: number
  label: string
  major: boolean
}

const GAP_PX = 6
const MINUTE_LEVELS = [720, 360, 180, 120, 60, 30, 15, 10, 5, 2, 1]
// Weights from 12 up (day, month, year) are fixed boundaries; below that are evenly thinned clock/day labels.
const MAJOR_MIN = 12
const YEAR_W = 20
const fixed = (w: number): boolean => w >= MAJOR_MIN
const MONTH_W = 13
// Each step divides the next, so every tier is a subset of the previous one and July (mo 6) survives all of them:
// 1 = all, 3 = Jan Apr Jul Oct, 6 = Jan Jul, 12 = Jul.
const MONTH_STEPS = [1, 3, 6, 12]
const keepMonth = (mo: number, step: number): boolean => (mo - 6) % step === 0

// Date field reads are the hot part while panning, so they are cached per timezone.
const cache = new Map<number, ReturnType<typeof fld>>()
// Candidate labels by level for a time range 7 spans wide; panning inside it only recomputes x positions.
let lvCache: {
  bars: Bar[]
  n: number
  bs: number
  tz: number | null
  fp: number
  from: number
  to: number
  span: number
  levels: Cand[][]
} | null = null
let cacheTz = tzOffsetMin
function fields(r: number): ReturnType<typeof fld> {
  if (cacheTz !== tzOffsetMin || cache.size > 200000) {
    cache.clear()
    cacheTz = tzOffsetMin
  }
  let f = cache.get(r)
  if (!f) {
    f = fld(r)
    cache.set(r, f)
  }
  return f
}

function lowerBound(bars: Bar[], t: number): number {
  let lo = 0
  let hi = bars.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (bars[mid].time < t) lo = mid + 1
    else hi = mid
  }
  return lo
}

interface Cand extends AxisTick {
  x: number
  w: number
  mo?: number
}
interface Placed {
  x: number
  w: number
  weight: number
  tick: AxisTick
}

/**
 * Time axis labels placed on bar times (extrapolated past both ends of the data). Year, month
 * and day boundaries are always kept. Clock values (or days on daily+ charts) are thinned by a
 * single uniform level: the finest round step (e.g. every 5 minutes) whose labels do not
 * collide with each other, so the spacing stays even instead of random labels disappearing.
 */
export function axisTicks(
  bars: Bar[],
  left: number,
  right: number,
  widthPx: number,
  barSeconds: number,
  measure: (label: string, major: boolean) => number
): AxisTick[] {
  const P = (globalThis as { __axp?: (n: string, ms: number) => void }).__axp
  const t0 = P ? performance.now() : 0
  const span = right - left
  const n = bars.length
  if (!n || !(span > 0) || !(widthPx > 0) || !(barSeconds > 0)) return []
  const daily = barSeconds >= 86400
  // One extra span on each side keeps the chosen labels steady while panning.
  const fp = measure('0:00', false) * 1000 + measure('2026', true)
  const c0 = lvCache
  const hit =
    !!c0 &&
    c0.bars === bars &&
    c0.n === n &&
    c0.bs === barSeconds &&
    c0.tz === tzOffsetMin &&
    c0.fp === fp &&
    c0.from <= left - span &&
    c0.to >= right + span &&
    span >= c0.span * 0.7
  const pad = hit ? 1 : 3
  const from = left - pad * span
  const to = right + pad * span
  const first = bars[0].time
  const last = bars[n - 1].time
  let levels: Cand[][]
  if (hit && c0) levels = c0.levels
  else {
    let times: number[] = []
    const before = Math.min(2000, Math.floor((first - from) / barSeconds))
    for (let i = before; i > 0; i--) {
      const t = first - i * barSeconds
      if (t <= to) times.push(t)
    }
    for (let i = lowerBound(bars, from); i < n && bars[i].time <= to; i++) times.push(bars[i].time)
    const skip = Math.max(1, Math.ceil((from - last) / barSeconds))
    for (let i = skip; i < skip + 2000 && last + i * barSeconds <= to; i++) {
      times.push(last + i * barSeconds)
    }
    // Wide views can pull in the whole history (100k+ bars). Thin the candidate times so
    // tick placement stays O(pixels) instead of O(bars). Candidates stay >= 8 per pixel, so
    // stride sampling keeps year/month/day boundaries within a sub-pixel. Below 1h bars the
    // wall-clock hour boundaries (gap-shifted realTime) are kept too, so round clock labels survive.
    const keepHours = barSeconds < 3600
    const MAX_TIMES = Math.max(4000, (widthPx * 8 * (pad * 2 + 1)) / 3)
    if (times.length > MAX_TIMES) {
      const stride = Math.max(1, Math.floor(times.length / MAX_TIMES))
      const thinned: number[] = []
      for (let i = 0; i < times.length; i++) {
        const t = times[i]
        if (i % stride === 0 || i === times.length - 1 || (keepHours && realTime(t) % 3600 === 0)) {
          if (thinned[thinned.length - 1] !== t) thinned.push(t)
        }
      }
      // Safety net: if boundary entries still overflow, fall back to pure stride sampling.
      if (thinned.length > MAX_TIMES * 2) {
        const cut: number[] = []
        for (let i = 0; i < thinned.length; i += Math.ceil(thinned.length / MAX_TIMES)) {
          cut.push(thinned[i])
        }
        const lastT = thinned[thinned.length - 1]
        if (cut[cut.length - 1] !== lastT) cut.push(lastT)
        times = cut
      } else {
        times = thinned
      }
    }

    const t1 = P ? performance.now() : 0
    if (P) P('times', t1 - t0)
    levels = []
    const widths = new Map<string, number>()
    const add = (weight: number, t: number, label: string, major: boolean, mo?: number) => {
      let w = widths.get(label)
      if (w === undefined) {
        w = measure(label, major)
        widths.set(label, w)
      }
      const x = ((t - left) / span) * widthPx
      ;(levels[weight] ??= []).push({ t, label, major, x, w, mo })
    }
    // Daily+ bars are read half a day later so timezone and DST offsets cannot move them a date back.
    const nudge = daily ? 43200 : 0
    let p = fields(realTime(times[0] ?? 0) + nudge)
    for (let i = 1; i < times.length; i++) {
      const t = times[i]
      const f = fields(realTime(t) + nudge)
      if (f.y !== p.y) add(YEAR_W, t, String(f.y), true)
      else if (f.mo !== p.mo) add(MONTH_W, t, MONTHS[f.mo], true, f.mo)
      else if (daily) add(f.wd < p.wd ? 2 : 1, t, String(f.day), false)
      else if (f.day !== p.day) add(MAJOR_MIN, t, String(f.day), true)
      else {
        // Only bars sitting exactly on a round clock value get a label (10:00, 10:05, 10:10).
        const m = f.h * 60 + f.mi
        const k = MINUTE_LEVELS.findIndex((s) => m % s === 0)
        if (k >= 0) add(MINUTE_LEVELS.length - k, t, hm12(f), false)
      }
      p = f
    }

    lvCache = { bars, n, bs: barSeconds, tz: tzOffsetMin, fp, from, to, span, levels }
  }
  for (const L of levels) if (L) for (const c of L) c.x = ((c.t - left) / span) * widthPx
  const t2 = P ? performance.now() : 0
  if (P) P('levels', t2 - t0)
  const place = (
    minLevel: number,
    step: number
  ): { placed: Placed[]; clash: boolean; monthClash: boolean } => {
    const placed: Placed[] = []
    let clash = false
    let monthClash = false
    // Every label in this pass gets the widest label's width, so spacing is uniform and a whole tier drops in one go.
    let W = 0
    let monthSeen = false
    for (let l = levels.length - 1; l >= 1; l--) {
      if (!fixed(l) && l < minLevel) continue
      for (const c of levels[l] ?? []) {
        if (c.x < 0 || c.x > widthPx) continue
        if (l === MONTH_W && !keepMonth(c.mo ?? 0, step)) continue
        if (c.w > W) W = c.w
        if (l === MONTH_W) monthSeen = true
      }
    }
    // Month labels take the year label width even when no year is in view, so they thin out evenly.
    if (monthSeen) W = Math.max(W, measure('2026', true))
    for (let l = levels.length - 1; l >= 1; l--) {
      if (!fixed(l) && l < minLevel) continue
      for (const c of levels[l] ?? []) {
        if (l === MONTH_W && !keepMonth(c.mo ?? 0, step)) continue
        let lo = 0
        let hi = placed.length
        while (lo < hi) {
          const mid = (lo + hi) >> 1
          if (placed[mid].x < c.x) lo = mid + 1
          else hi = mid
        }
        const a = placed[lo - 1]
        const b = placed[lo]
        const hitA = a && c.x - a.x < W + GAP_PX
        const hitB = b && b.x - c.x < W + GAP_PX
        if (hitA || hitB) {
          // Dropping a label because of a year/month/day label is fine; dropping it because of
          // another clock label means this level is too dense.
          if (l === MONTH_W) {
            if (c.x >= 0 && c.x <= widthPx) monthClash = true
          } else if (
            l < MAJOR_MIN &&
            ((hitA && a.weight < MAJOR_MIN) || (hitB && b.weight < MAJOR_MIN))
          )
            clash = true
          continue
        }
        placed.splice(lo, 0, {
          x: c.x,
          w: W,
          weight: l,
          tick: { t: c.t, label: c.label, major: c.major }
        })
      }
    }
    return { placed, clash, monthClash }
  }

  // Smallest uniform month step (every k-th month from January) whose labels do not collide.
  let step = MONTH_STEPS[MONTH_STEPS.length - 1]
  for (const k of MONTH_STEPS) {
    if (!place(99, k).monthClash) {
      step = k
      break
    }
  }
  // Clock levels whose step is narrower than a label can never fit, so the search starts past them.
  let L0 = 1
  if (!daily) {
    const minW = measure('0:00', false) + GAP_PX
    while (
      L0 < MAJOR_MIN - 1 &&
      (MINUTE_LEVELS[MINUTE_LEVELS.length - L0] * 60 * widthPx) / span < minW
    )
      L0++
  }
  if (P) P('place', performance.now() - t2)
  let result = place(L0, step)
  for (let L = L0 + 1; result.clash && L < MAJOR_MIN; L++) result = place(L, step)
  return result.placed.filter((p) => p.x >= 0 && p.x <= widthPx).map((p) => p.tick)
}
