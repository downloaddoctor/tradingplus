import type { SeriesData, TradeRec } from '@tradingplus/lang'
import { runBacktest } from './run'
import type { Metrics } from './metrics'

export type Summary = Omit<Metrics, 'equity' | 'drawdown'>
export type ScoreKey = 'netPnl' | 'sharpe' | 'sortino' | 'profitFactor' | 'winRate' | 'avgTrade'
export type Grid = Record<string, number[]>
export type Params = Record<string, number>

export interface ExperimentOptions {
  by?: ScoreKey
  minTrades?: number
  top?: number
  /** Random search: evaluate only this many combinations drawn from the grid (seeded, no repeats). */
  samples?: number
  seed?: number
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Full grid, or a deterministic random subset of it when opts.samples is set. */
export function pickCombos(grid: Grid, opts: ExperimentOptions): Params[] {
  const all = expandGrid(grid)
  const n = opts.samples
  if (!n || n >= all.length) return all
  const rnd = mulberry32(opts.seed ?? 1)
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    const t = all[i]
    all[i] = all[j]
    all[j] = t
  }
  return all.slice(0, Math.max(1, Math.floor(n)))
}

export const MAX_COMBOS = 5000

export interface Band {
  p5: number
  p50: number
  p95: number
}

export interface MonteCarloResult {
  runs: number
  trades: number
  seed: number
  maxDrawdown: Band
  netPnl: Band
  probLoss: number
}

/** Seeded Monte Carlo on a trade list: shuffle order for drawdown risk, bootstrap with replacement for net P&L spread. */
export function monteCarlo(trades: TradeRec[], runs = 1000, seed = 1): MonteCarloResult {
  const pnl = trades.map((t) => t.pnl)
  const n = pnl.length
  const rnd = mulberry32(seed)
  const band = (v: number[]): Band => {
    const s = [...v].sort((a, b) => a - b)
    const at = (p: number): number =>
      s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0
    return { p5: at(0.05), p50: at(0.5), p95: at(0.95) }
  }
  const dds: number[] = []
  const nets: number[] = []
  for (let r = 0; r < runs && n > 0; r++) {
    const a = pnl.slice()
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1))
      const t = a[i]
      a[i] = a[j]
      a[j] = t
    }
    let eq = 0
    let peak = 0
    let dd = 0
    for (const x of a) {
      eq += x
      peak = Math.max(peak, eq)
      dd = Math.max(dd, peak - eq)
    }
    dds.push(dd)
    let net = 0
    for (let i = 0; i < n; i++) net += pnl[Math.floor(rnd() * n)]
    nets.push(net)
  }
  return {
    runs: dds.length,
    trades: n,
    seed,
    maxDrawdown: band(dds),
    netPnl: band(nets),
    probLoss: nets.length ? nets.filter((x) => x <= 0).length / nets.length : 0
  }
}

function cut(a: ArrayLike<number>, from: number, to: number): ArrayLike<number> {
  return ArrayBuffer.isView(a)
    ? (a as Float64Array).subarray(from, to)
    : (a as number[]).slice(from, to)
}

export function sliceData(d: SeriesData, from: number, to: number): SeriesData {
  return {
    time: cut(d.time, from, to),
    open: cut(d.open, from, to),
    high: cut(d.high, from, to),
    low: cut(d.low, from, to),
    close: cut(d.close, from, to),
    volume: cut(d.volume, from, to)
  }
}

/** Chronological split: the last (1 - trainFrac) of the bars is the holdout. Never shuffled. */
export function splitTrainTest(
  d: SeriesData,
  trainFrac = 0.7
): { train: SeriesData; test: SeriesData } {
  const n = d.close.length
  const cut = Math.max(1, Math.min(n - 1, Math.floor(n * trainFrac)))
  return { train: sliceData(d, 0, cut), test: sliceData(d, cut, n) }
}

/** Cartesian product, keys sorted so the order is deterministic. */
export function expandGrid(grid: Grid): Params[] {
  let out: Params[] = [{}]
  for (const key of Object.keys(grid).sort()) {
    const next: Params[] = []
    for (const o of out) for (const v of grid[key]) next.push({ ...o, [key]: v })
    out = next
    if (out.length > MAX_COMBOS)
      throw new Error('grid too large (max ' + MAX_COMBOS + ' combinations)')
  }
  return out
}

export function summary(m: Metrics): Summary {
  const { equity: _e, drawdown: _d, ...rest } = m
  return rest
}

function score(s: Summary, by: ScoreKey, minTrades: number): number {
  if (s.trades < minTrades) return -Infinity
  const v = s[by]
  return typeof v === 'number' && Number.isFinite(v) ? v : -Infinity
}

export interface Scored {
  inputs: Params
  metrics: Summary
  score: number | null
}

export function evaluate(
  source: string,
  data: SeriesData,
  combos: Params[],
  by: ScoreKey,
  minTrades: number
): Scored[] {
  const out: Scored[] = []
  for (const inputs of combos) {
    const r = runBacktest(source, data, { inputs })
    if (!r.ok || !r.metrics) throw new Error(r.error ?? 'run failed')
    const metrics = summary(r.metrics)
    const sc = score(metrics, by, minTrades)
    out.push({ inputs, metrics, score: Number.isFinite(sc) ? sc : null })
  }
  return out
}

export function rank(list: Scored[]): Scored[] {
  const s = (x: Scored): number => (x.score === null ? -Infinity : x.score)
  return [...list].sort((a, b) => s(b) - s(a))
}

export interface SweepResult {
  ok: boolean
  error?: string
  by: ScoreKey
  combos: number
  trainBars: number
  testBars: number
  top: Scored[]
  best?: { inputs: Params; train: Summary; holdout: Summary }
}

/**
 * Grid sweep tuned on the train split only. The holdout is run once, for the single best
 * train candidate, so the agent cannot tune on it.
 */
export function sweep(
  source: string,
  data: SeriesData,
  grid: Grid,
  trainFrac = 0.7,
  opts: ExperimentOptions = {}
): SweepResult {
  const by = opts.by ?? 'netPnl'
  const minTrades = opts.minTrades ?? 5
  const { train, test } = splitTrainTest(data, trainFrac)
  const base = {
    by,
    trainBars: train.close.length,
    testBars: test.close.length
  }
  try {
    const combos = pickCombos(grid, opts)
    const ranked = rank(evaluate(source, train, combos, by, minTrades))
    const best = ranked[0]
    const out: SweepResult = {
      ok: true,
      ...base,
      combos: combos.length,
      top: ranked.slice(0, opts.top ?? 10)
    }
    if (best && best.score !== null) {
      const h = runBacktest(source, test, { inputs: best.inputs })
      if (h.ok && h.metrics) {
        out.best = { inputs: best.inputs, train: best.metrics, holdout: summary(h.metrics) }
      }
    }
    return out
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : String(e),
      ...base,
      combos: 0,
      top: []
    }
  }
}

export interface WalkWindow {
  trainFrom: number
  trainTo: number
  testTo: number
  inputs: Params
  train: Summary
  test: Summary
}

export interface WalkResult {
  ok: boolean
  error?: string
  by: ScoreKey
  windows: WalkWindow[]
  outOfSample?: { trades: number; netPnl: number; winRate: number; profitableWindows: number }
}

/** Rolling walk-forward: tune on trainBars, trade the next testBars unseen, then roll by testBars. */
export function walkForward(
  source: string,
  data: SeriesData,
  grid: Grid,
  trainBars: number,
  testBars: number,
  opts: ExperimentOptions = {}
): WalkResult {
  const by = opts.by ?? 'netPnl'
  const minTrades = opts.minTrades ?? 5
  const n = data.close.length
  const windows: WalkWindow[] = []
  try {
    const combos = pickCombos(grid, opts)
    for (let s = 0; s + trainBars + testBars <= n; s += testBars) {
      const tr = sliceData(data, s, s + trainBars)
      const best = rank(evaluate(source, tr, combos, by, minTrades))[0]
      if (!best) continue
      const te = runBacktest(source, sliceData(data, s + trainBars, s + trainBars + testBars), {
        inputs: best.inputs
      })
      if (!te.ok || !te.metrics) throw new Error(te.error ?? 'run failed')
      windows.push({
        trainFrom: s,
        trainTo: s + trainBars,
        testTo: s + trainBars + testBars,
        inputs: best.inputs,
        train: best.metrics,
        test: summary(te.metrics)
      })
    }
    const trades = windows.reduce((a, w) => a + w.test.trades, 0)
    const wins = windows.reduce((a, w) => a + (w.test.winRate / 100) * w.test.trades, 0)
    return {
      ok: true,
      by,
      windows,
      outOfSample: {
        trades,
        netPnl: windows.reduce((a, w) => a + w.test.netPnl, 0),
        winRate: trades ? (wins / trades) * 100 : 0,
        profitableWindows: windows.filter((w) => w.test.netPnl > 0).length
      }
    }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e), by, windows }
  }
}
