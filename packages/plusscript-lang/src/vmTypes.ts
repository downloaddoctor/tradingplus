export interface PlotSeries {
  title: string
  color: string
  width?: number
  values: number[]
  colors?: string[]
  style?: string
  level?: number
  size?: number
  autoSize?: boolean
}

export interface FillDef {
  a: number
  b: number
  color: string
  colors?: string[]
  shown?: boolean[]
}

export interface ShapeMark {
  bar: number
  color: string
  loc: string
  y?: number
  shape: string
  size?: number | 'auto'
}

export interface AlertHit {
  bar: number
  title: string
}

export interface BgColor {
  bar: number
  color: string
}

export interface TradeRec {
  id: string
  dir: number
  qty: number
  entryBar: number
  entryPrice: number
  exitBar: number
  exitPrice: number
  pnl: number
  fee?: number
}

export interface OpenPos {
  id: string
  dir: number
  qty: number
  entryBar: number
  entryPrice: number
}

export interface RunResult {
  trades: TradeRec[]
  openPos?: OpenPos | null
  results: string[]
  plots: number[]
  hlines: number[]
  series: PlotSeries[]
  bgcolors: BgColor[]
  inputs: InputDef[]
  fills: FillDef[]
  alerts: AlertHit[]
  shapes: ShapeMark[]
  draws: Array<Record<string, unknown>>
  overlay: boolean
  session?: unknown
}

/**
 * Flat candle series exposed to scripts through the built-in accessors
 * open(i)/high(i)/low(i)/close(i)/volume(i)/time(i) plus bars().
 */
export interface SeriesData {
  time: ArrayLike<number>
  open: ArrayLike<number>
  high: ArrayLike<number>
  low: ArrayLike<number>
  close: ArrayLike<number>
  volume: ArrayLike<number>
}

export interface RunOptions {
  // true when the last bar of `data` is the still-forming realtime bar
  live?: boolean
  // input overrides keyed by input name
  inputs?: Record<string, number | string>
  // bar mode only: capture the state at the start of the last bar into RunResult.session
  snapshot?: boolean
  // session from an earlier snapshot run on the same script/inputs/history: re-runs only the last bar
  resume?: unknown
  // facts about the instrument on the chart (syminfo.*); defaults when absent
  syminfo?: { mintick?: number; ticker?: string }
}

export interface InputDef {
  name: string
  kind: 'int' | 'float' | 'bool' | 'color' | 'time' | 'enum'
  options?: string[]
  tooltip?: string
  min?: number
  max?: number
  step?: number
  // name of another input that must be non-zero for this one to be enabled; 'false' = always disabled
  active?: string
  def: number | string
  title?: string
  group?: string
  inline?: string
}
