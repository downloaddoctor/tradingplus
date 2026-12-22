export { computeMetrics } from './metrics'
export type { Metrics } from './metrics'
export { runBacktest } from './run'
export type { BacktestOptions, BacktestResult } from './run'
export {
  sweep,
  walkForward,
  splitTrainTest,
  expandGrid,
  sliceData,
  monteCarlo,
  evaluate,
  rank,
  summary,
  pickCombos
} from './experiments'
export type { MonteCarloResult, Band } from './experiments'
export type {
  Grid,
  Params,
  Scored,
  ScoreKey,
  Summary,
  SweepResult,
  WalkResult,
  WalkWindow,
  ExperimentOptions
} from './experiments'
