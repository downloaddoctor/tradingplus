export interface Bar {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume?: number
  // real (wall-clock) time when `time` was shifted to close gaps
  rt?: number
}

export interface ParseResult {
  bars: Bar[]
  skipped: number
  warnings: string[]
}
