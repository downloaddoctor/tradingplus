import type { SeriesData } from '@tradingplus/lang'
import type { Params, ScoreKey, Summary } from '@tradingplus/backtester'

/** One unit of work for an optimizer worker. Every task carries the data it needs. */
export type WorkerTask =
  | {
      kind: 'eval'
      source: string
      data: SeriesData
      combos: Params[]
      by: ScoreKey
      minTrades: number
    }
  | { kind: 'once'; source: string; data: SeriesData; inputs: Params }
  | {
      kind: 'window'
      source: string
      data: SeriesData
      trainBars: number
      combos: Params[]
      by: ScoreKey
      minTrades: number
    }

export interface OnceResult {
  metrics: Summary
}

export interface WindowResult {
  inputs: Params
  train: Summary
  test: Summary
}
