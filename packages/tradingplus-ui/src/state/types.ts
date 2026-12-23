import { COLOR } from './tokens'
import type { InputDef } from '@tradingplus/lang'

export interface PlotSeriesUi {
  title: string
  color: string
  width?: number
  values: ArrayLike<number>
  colors?: string[]
  style?: string
  level?: number
  size?: number
  autoSize?: boolean
}

export interface TradeUi {
  id: string
  dir: number
  qty: number
  entryBar: number
  entryPrice: number
  exitBar: number
  exitPrice: number
  pnl: number
  fee?: number
  open?: boolean
}

export interface ShapeUi {
  bar: number
  color: string
  loc: string
  y?: number
  shape: string
  size?: number | 'auto'
}

export interface ReplayState {
  picking?: boolean
  active: boolean
  playing: boolean
  speed: number
  time: number
  // Replay start time: stepping back never goes before it, so the start snapshot stays valid.
  start?: number
}

export interface FillUi {
  a: number
  b: number
  color: string
  colors?: string[]
  shown?: boolean[]
}

export type ToolType =
  | 'cursor'
  | 'crosshair'
  | 'trendline'
  | 'hline'
  | 'vline'
  | 'fib'
  | 'rect'
  | 'channel'
  | 'path'
  | 'dateprice'
  | 'long'
  | 'short'

export interface DrawingPoint {
  time: number
  price: number
}

export type ExtendMode = 'none' | 'left' | 'right' | 'both'

export interface LevelStyle {
  value: number
  color?: string
  visible: boolean
  dash?: boolean
  dot?: boolean
  width?: number
}

export interface DrawingStyle {
  width: number
  dash: boolean
  dot?: boolean
  fill?: boolean
  fillColor?: string
  fillOpacity?: number
  extend?: ExtendMode
  middle?: boolean
  middleColor?: string
  middleWidth?: number
  middleDash?: boolean
  // fib: own style for the diagonal line between the two anchors (the base line row styles the level lines)
  diagColor?: string
  diagWidth?: number
  diagDash?: boolean
  diagDot?: boolean
  textColor?: string
  fontSize?: number
  bold?: boolean
  italic?: boolean
  vAlign?: 'top' | 'middle' | 'bottom'
  hAlign?: 'left' | 'center' | 'right'
  levels?: LevelStyle[]
  border?: boolean
  borderColor?: string
  labelColor?: string
  labelBg?: boolean
  labelBgColor?: string
  stats?: 'price' | 'bars' | 'both'
}

export interface Drawing {
  id: string
  tool: ToolType
  points: DrawingPoint[]
  color: string
  text?: string
  visible?: boolean
  locked?: boolean
  style?: DrawingStyle
}

export interface DrawingTemplate {
  id: string
  name: string
  tool: ToolType
  color: string
  style: DrawingStyle
}

export type IndicatorType = 'sma' | 'ema' | 'rsi' | 'macd' | 'bollinger' | 'volume'

export interface IndicatorParams {
  period?: number
  fast?: number
  slow?: number
  signal?: number
  mult?: number
}

export interface IndicatorConfig {
  id: string
  chartId?: string
  type: IndicatorType
  color: string
  params: IndicatorParams
  hidden?: boolean
}

export const INDICATOR_LABELS: Record<IndicatorType, string> = {
  sma: 'SMA',
  ema: 'EMA',
  rsi: 'RSI',
  macd: 'MACD',
  bollinger: 'Bollinger Bands',
  volume: 'Volume'
}

export const INDICATOR_COLORS: Record<IndicatorType, string> = {
  sma: COLOR.warn,
  ema: COLOR.up,
  rsi: COLOR.purple,
  macd: COLOR.accent,
  bollinger: COLOR.muted,
  volume: COLOR.up
}

export const INDICATOR_PARAM_DEFAULTS: Record<IndicatorType, IndicatorParams> = {
  sma: { period: 20 },
  ema: { period: 20 },
  rsi: { period: 14 },
  macd: { fast: 12, slow: 26, signal: 9 },
  bollinger: { period: 20, mult: 2 },
  volume: {}
}

export interface ScriptIndicator {
  id: string
  chartId?: string
  title: string
  source: string
  inputs: Record<string, number | string>
  hidden?: boolean
  // legacy mute flag, no longer used
  alertsOff?: boolean
  // instrument ids this indicator's alerts are enabled for (the bell in the chart legend toggles the open symbol).
  // The open symbol always alerts (through ScriptIndicatorRunners) whether or not it is listed; the listed others alert through watchAlerts.ts.
  watch?: string[]
  scriptId?: string
  versionId?: string
}

export interface ScriptDef {
  id: string
  title: string
  source: string
}

export interface ScriptIndResult {
  draws?: Array<Record<string, unknown>>
  shapes?: ShapeUi[]
  fills?: FillUi[]
  bgcolors?: { bar: number; color: string }[]
  alerts?: { bar: number; title: string }[]
  hlines?: number[]
  trades?: TradeUi[]
  inputs?: InputDef[]
  error?: string
  series: PlotSeriesUi[]
  dataKey?: string
  // number of bars the script processed in its last run
  bars?: number
  firstTime: number
  overlay: boolean
}

export interface CanvasSettings {
  background: string
  showGridX: boolean
  showGridY: boolean
  gridColor: string
  crosshairColor: string
  textColor: string
  textSize: number
  marginTop: number
  marginBottom: number
  marginRight: number
  colorByPrev: boolean
  bodyOn: boolean
  bodyUp: string
  bodyDown: string
  wickOn: boolean
  wickUp: string
  wickDown: string
  precision: string
  timezone: string
  alertLines: boolean
  alertLinesColor: string
  alertsOnlyActive: boolean
  alertVolumeOn: boolean
  alertVolume: number
  toastAutoHide: boolean
}

export const DEFAULT_CANVAS_SETTINGS: CanvasSettings = {
  colorByPrev: false,
  bodyOn: true,
  bodyUp: COLOR.up,
  bodyDown: COLOR.down,
  wickOn: true,
  wickUp: COLOR.up,
  wickDown: COLOR.down,
  precision: 'default',
  timezone: 'local',
  background: '#000000',
  showGridX: true,
  showGridY: true,
  gridColor: '#1a1a1a',
  crosshairColor: COLOR.muted,
  textColor: '#d1d4dc',
  textSize: 11,
  marginTop: 10,
  marginBottom: 10,
  marginRight: 20,
  alertLines: true,
  alertLinesColor: COLOR.white,
  alertsOnlyActive: true,
  alertVolumeOn: true,
  alertVolume: 100,
  toastAutoHide: true
}

export type OrderKind =
  | 'placed'
  | 'modified'
  | 'cancelled'
  | 'executed'
  | 'rejected'
  | 'held'
  | 'alert'
  | 'info'
  | 'error'

/** One changed field of a modified order: the card shows 'label  from → to'. */
export interface ToastChange {
  label: string
  from?: number
  to?: number
}

/** Structured part of an order toast: the card shows it instead of the plain title line. */
export interface ToastExtra {
  // what happened, e.g. 'Order modified'
  head?: string
  side?: 'BUY' | 'SELL'
  detail?: string
  // longer text shown wrapped under the headline, e.g. why the broker refused an order
  note?: string
  // true = no beep (a follow-up of a toast that already beeped)
  quiet?: boolean
  changes?: ToastChange[]
}

export type AlertLogEntry = {
  kind?: OrderKind
  extra?: ToastExtra
  id: string
  title: string
  symbol: string
  time: number
}

export type PriceAlert = {
  id: string
  price: number
  symbol: string
  cond?: 'cross' | 'up' | 'down' | 'gt' | 'lt'
  trigger?: 'once' | 'every'
  expires?: number
  message?: string
  name?: string
}
