import type { TradeRec } from '@tradingplus/lang'

export interface Metrics {
  trades: number
  netPnl: number
  winRate: number
  profitFactor: number | null
  avgTrade: number
  maxDrawdown: number
  sharpe: number | null
  sortino: number | null
  fees: number
  equity: number[]
  drawdown: number[]
}

const fin = (x: number): number | null => (Number.isFinite(x) ? x : null)

/** Pure trade-list scoring; same maths as the UI strategy report. Deterministic. */
export function computeMetrics(trades: TradeRec[]): Metrics {
  const sorted = [...trades].sort((a, b) => a.exitBar - b.exitBar)
  let eq = 0
  let peak = 0
  let maxDd = 0
  let grossWin = 0
  let grossLoss = 0
  let wins = 0
  const equity: number[] = [0]
  const drawdown: number[] = [0]
  for (const t of sorted) {
    eq += t.pnl
    if (t.pnl > 0) {
      wins++
      grossWin += t.pnl
    } else grossLoss += -t.pnl
    peak = Math.max(peak, eq)
    const d = peak - eq
    maxDd = Math.max(maxDd, d)
    equity.push(eq)
    drawdown.push(-d)
  }
  const n = sorted.length
  const rets = sorted.map((t) => t.pnl / Math.max(1e-9, Math.abs(t.entryPrice * t.qty)))
  const mean = n ? rets.reduce((a, r) => a + r, 0) / n : 0
  const sd = n > 1 ? Math.sqrt(rets.reduce((a, r) => a + (r - mean) ** 2, 0) / (n - 1)) : 0
  const dsd = n > 1 ? Math.sqrt(rets.reduce((a, r) => a + Math.min(0, r) ** 2, 0) / n) : 0
  return {
    trades: n,
    netPnl: eq,
    winRate: n ? (wins / n) * 100 : 0,
    profitFactor: grossLoss > 0 ? fin(grossWin / grossLoss) : null,
    avgTrade: n ? eq / n : 0,
    maxDrawdown: maxDd,
    sharpe: sd > 0 ? fin(mean / sd) : null,
    sortino: dsd > 0 ? fin(mean / dsd) : null,
    fees: sorted.reduce((a, t) => a + (t.fee ?? 0), 0),
    equity,
    drawdown
  }
}
