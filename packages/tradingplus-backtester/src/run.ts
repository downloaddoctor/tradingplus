import { execute } from '@tradingplus/lang'
import type { SeriesData, TradeRec, InputDef } from '@tradingplus/lang'
import { computeMetrics } from './metrics'
import type { Metrics } from './metrics'

export interface BacktestOptions {
  inputs?: Record<string, number | string>
}

export interface BacktestResult {
  ok: boolean
  error?: string
  bars: number
  ms: number
  metrics?: Metrics
  trades?: TradeRec[]
  inputs?: InputDef[]
  logs?: string[]
}

/** Headless run: no UI, no DOM. Returns plain JSON-serialisable data. */
export function runBacktest(
  source: string,
  data: SeriesData,
  opts: BacktestOptions = {}
): BacktestResult {
  const t0 = Date.now()
  const bars = data.close.length
  try {
    const r = execute(source, data, { inputs: opts.inputs })
    return {
      ok: true,
      bars,
      ms: Date.now() - t0,
      metrics: computeMetrics(r.trades ?? []),
      trades: r.trades ?? [],
      inputs: r.inputs ?? [],
      logs: (r.results ?? []).slice(-50)
    }
  } catch (e) {
    return {
      ok: false,
      bars,
      ms: Date.now() - t0,
      error: e instanceof Error ? e.message : String(e)
    }
  }
}
