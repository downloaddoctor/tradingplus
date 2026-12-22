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
