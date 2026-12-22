import type { TradeUi } from '../state/store'

/** What a strategy report shows about the script that produced it (built by navSources.reportMeta). */
export interface ReportMeta {
  title: string
  symbol: string
  timeframe: number
  inputs: { name: string; value: string; kind: string; group?: string }[]
}

export interface Side {
  n: number
  wins: number
  losses: number
  net: number
  gw: number
  gl: number
  fees: number
  winRate: number
  pf: number
  avg: number
  avgWin: number
  avgLoss: number
  ratio: number
  largestWin: number
  largestLoss: number
  avgBars: number
  avgBarsWin: number
  avgBarsLoss: number
  maxConsWins: number
  maxConsLosses: number
}

export function sideStats(ts: TradeUi[]): Side {
  let net = 0
  let gw = 0
  let gl = 0
  let fees = 0
  let wins = 0
  let losses = 0
  let lw = 0
  let ll = 0
  let bars = 0
  let bw = 0
  let bl = 0
  let cw = 0
  let cl = 0
  let mcw = 0
  let mcl = 0
  for (const t of ts) {
    net += t.pnl
    fees += t.fee ?? 0
    const b = t.exitBar - t.entryBar
    bars += b
    if (t.pnl > 0) {
      wins++
      gw += t.pnl
      bw += b
      lw = Math.max(lw, t.pnl)
      cw++
      cl = 0
      mcw = Math.max(mcw, cw)
    } else {
      losses++
      gl += -t.pnl
      bl += b
      ll = Math.min(ll, t.pnl)
      cl++
      cw = 0
      mcl = Math.max(mcl, cl)
    }
  }
  const n = ts.length
  const avgWin = wins ? gw / wins : NaN
  const avgLoss = losses ? -gl / losses : NaN
  return {
    n,
    wins,
    losses,
    net,
    gw,
    gl,
    fees,
    winRate: n ? (wins / n) * 100 : NaN,
    pf: gl > 0 ? gw / gl : gw > 0 ? Infinity : NaN,
    avg: n ? net / n : NaN,
    avgWin,
    avgLoss,
    ratio: gl > 0 && wins ? avgWin / -avgLoss : NaN,
    largestWin: wins ? lw : NaN,
    largestLoss: losses ? ll : NaN,
    avgBars: n ? bars / n : NaN,
    avgBarsWin: wins ? bw / wins : NaN,
    avgBarsLoss: losses ? bl / losses : NaN,
    maxConsWins: mcw,
    maxConsLosses: mcl
  }
}

/** One bar of the P&L distribution: trades with lo <= pnl < hi (the last bucket includes hi). */
export interface Bucket {
  lo: number
  hi: number
  n: number
}

export interface Report {
  // trades in exit order
  sorted: TradeUi[]
  all: Side
  long: Side
  short: Side
  // cumulative P&L after each trade, starting at 0
  equity: number[]
  // distance below the equity peak after each trade (zero or negative), same length as equity
  dd: number[]
  maxDd: number
  maxDdPct: number
  sharpe: number
  sortino: number
  buyHold: number
  // buy and hold P&L at each trade exit, same length as equity; empty when it cannot be computed
  hold: number[]
  buckets: Bucket[]
}

const BUCKETS = 12

/** Everything the strategy report shows, from the trades (bar indexes into `bars`) and the initial capital. Pure. */
export function buildReport(trades: TradeUi[], bars: { close: number }[], capital: number): Report {
  const sorted = [...trades].sort((a, b) => a.exitBar - b.exitBar)
  const all = sideStats(sorted)
  const long = sideStats(sorted.filter((t) => t.dir > 0))
  const short = sideStats(sorted.filter((t) => t.dir < 0))
  let eq = 0
  let peak = 0
  let maxDd = 0
  let maxDdPct = 0
  const equity: number[] = [0]
  const dd: number[] = [0]
  for (const t of sorted) {
    eq += t.pnl
    peak = Math.max(peak, eq)
    const d = peak - eq
    maxDd = Math.max(maxDd, d)
    maxDdPct = Math.max(maxDdPct, (d / (capital + peak)) * 100)
    equity.push(eq)
    dd.push(d > 0 ? -d : 0)
  }
  const n = sorted.length
  const rets = sorted.map((t) => t.pnl / Math.max(1e-9, Math.abs(t.entryPrice * t.qty)))
  const mean = n ? rets.reduce((a, x) => a + x, 0) / n : 0
  const sd = n > 1 ? Math.sqrt(rets.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1)) : 0
  const dsd = n > 1 ? Math.sqrt(rets.reduce((a, x) => a + Math.min(0, x) ** 2, 0) / n) : 0
  // Buy & hold: invest the initial capital at the first entry price, hold to the last bar.
  let buyHold = NaN
  let hold: number[] = []
  if (n > 0 && bars.length > 0) {
    const first = sorted.reduce((a, t) => (t.entryBar < a.entryBar ? t : a), sorted[0])
    if (first.entryPrice > 0) {
      const at = (close: number) => ((close - first.entryPrice) / first.entryPrice) * capital
      buyHold = at(bars[bars.length - 1].close)
      hold = [0]
      for (const t of sorted) {
        const c = bars[t.exitBar]?.close
        hold.push(c === undefined ? hold[hold.length - 1] : at(c))
      }
    }
  }
  let buckets: Bucket[] = []
  if (n > 0) {
    let lo = Infinity
    let hi = -Infinity
    for (const t of sorted) {
      if (t.pnl < lo) lo = t.pnl
      if (t.pnl > hi) hi = t.pnl
    }
    if (lo === hi) buckets = [{ lo, hi, n }]
    else {
      const w = (hi - lo) / BUCKETS
      buckets = Array.from({ length: BUCKETS }, (_, k) => ({
        lo: lo + k * w,
        hi: lo + (k + 1) * w,
        n: 0
      }))
      for (const t of sorted) buckets[Math.min(BUCKETS - 1, Math.floor((t.pnl - lo) / w))].n++
    }
  }
  return {
    sorted,
    all,
    long,
    short,
    equity,
    dd,
    maxDd,
    maxDdPct,
    sharpe: sd > 0 ? mean / sd : NaN,
    sortino: dsd > 0 ? mean / dsd : NaN,
    buyHold,
    hold,
    buckets
  }
}
