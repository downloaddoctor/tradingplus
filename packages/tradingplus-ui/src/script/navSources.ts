import type { Bar } from '@tradingplus/chart-engine'
import { instrumentLabel } from '@tradingplus/data-adapters'
import type { InputDef } from '@tradingplus/lang'
import { DEFAULT_CHART_ID as CHART_ID } from '../state/chartId'
import { wallLowerBound } from './scriptIndicatorOverlays'
import type { ScriptIndicator, ScriptIndResult, TradeUi } from '../state/store'
import type { ReportMeta } from './strategyStats'

// Pure derivations of the navigator (labels/alerts/trades) and strategy-report sources from script results.
// Extracted from App.tsx so they are testable and App.tsx only wires state.

export interface NavSource {
  id: string
  title: string
  times: number[]
}

type Results = Record<string, ScriptIndResult>

/** Key of the data a script result was computed for: symbol and interval, so a symbol switch never shows the old symbol's result. */
export const dataKeyOf = (symbol: string, timeframe: number): string => symbol + '|' + timeframe

// An indicator whose result belongs to this chart, is visible and was computed for the current data (dataKeyOf).
function usable(
  si: ScriptIndicator,
  r: ScriptIndResult | undefined,
  timeframe: number | string
): r is ScriptIndResult {
  if (si.hidden || (si.chartId ?? CHART_ID) !== CHART_ID) return false
  if (!r || r.overlay === false) return false
  return r.dataKey === undefined || r.dataKey === String(timeframe)
}

const uniqSorted = (ts: number[]): number[] =>
  ts.sort((a, b) => a - b).filter((t, i) => i === 0 || t !== ts[i - 1])

function barTimeAt(bars: Bar[], idx: number): number | null {
  if (bars.length < 2 || !Number.isFinite(idx)) return null
  const step = bars[1].time - bars[0].time
  const last = bars.length - 1
  const b = bars[Math.min(last, Math.max(0, idx))]
  return b.time + (idx > last ? (idx - last) * step : 0)
}

export function labelSources(
  bars: Bar[],
  draws: Array<Record<string, unknown>>,
  scriptHidden: boolean,
  scriptOffset: number,
  inds: ScriptIndicator[],
  results: Results,
  timeframe: number | string
): NavSource[] {
  const out: NavSource[] = []
  if (bars.length < 2) return out
  const step = bars[1].time - bars[0].time
  const last = bars.length - 1
  const collect = (list: Array<Record<string, unknown>>, offset: number): number[] => {
    const ts: number[] = []
    for (const d of list) {
      if (d.kind !== 'label' || d.deleted) continue
      const x = d.x
      if (typeof x !== 'number' || !Number.isFinite(x)) continue
      if (d.xloc === 'xloc.bar_time') {
        ts.push(x / 1000)
        continue
      }
      const i = offset + x
      const b = bars[Math.min(last, Math.max(0, i))]
      ts.push(b.time + (i > last ? (i - last) * step : 0))
    }
    return uniqSorted(ts)
  }
  if (!scriptHidden) {
    const ts = collect(draws, scriptOffset)
    if (ts.length > 0) out.push({ id: 'console', title: 'Console script', times: ts })
  }
  for (const si of inds) {
    const r = results[si.id]
    if (!usable(si, r, timeframe)) continue
    const ts = collect(r.draws ?? [], wallLowerBound(bars, r.firstTime))
    if (ts.length > 0) out.push({ id: si.id, title: si.title || 'Script', times: ts })
  }
  return out
}

export function alertSources(
  bars: Bar[],
  alerts: { bar: number }[],
  scriptHidden: boolean,
  scriptOffset: number,
  inds: ScriptIndicator[],
  results: Results,
  timeframe: number | string
): NavSource[] {
  const out: NavSource[] = []
  const collect = (list: { bar: number }[], offset: number): number[] => {
    const ts: number[] = []
    for (const a of list) {
      const t = barTimeAt(bars, offset + a.bar)
      if (t !== null) ts.push(t)
    }
    return uniqSorted(ts)
  }
  if (!scriptHidden) {
    const ts = collect(alerts, scriptOffset)
    if (ts.length > 0) out.push({ id: 'console', title: 'Console script', times: ts })
  }
  for (const si of inds) {
    const r = results[si.id]
    if (!usable(si, r, timeframe)) continue
    const ts = collect(r.alerts ?? [], wallLowerBound(bars, r.firstTime))
    if (ts.length > 0) out.push({ id: si.id, title: si.title || 'Script', times: ts })
  }
  return out
}

// entry bars only (exits are not navigable): console trades plus each visible indicator's trades
export function tradeSources(
  bars: Bar[],
  trades: TradeUi[],
  scriptOffset: number,
  inds: ScriptIndicator[],
  results: Results,
  timeframe: number | string
): NavSource[] {
  const ts: number[] = []
  for (const t of trades) {
    const a = barTimeAt(bars, scriptOffset + t.entryBar)
    if (a !== null) ts.push(a)
  }
  for (const si of inds) {
    const r = results[si.id]
    if (!usable(si, r, timeframe) || !r.trades) continue
    const off = wallLowerBound(bars, r.firstTime)
    for (const t of r.trades) {
      const a = barTimeAt(bars, off + t.entryBar)
      if (a !== null) ts.push(a)
    }
  }
  const times = uniqSorted(ts)
  return times.length > 0 ? [{ id: 'strategy', title: 'Strategy', times }] : []
}

// Closed trades of visible script indicators (else the console run), bars converted to displayBars indexes.
export function reportTrades(
  bars: Bar[],
  trades: TradeUi[],
  scriptOffset: number,
  inds: ScriptIndicator[],
  results: Results,
  timeframe: number | string
): TradeUi[] {
  const out: TradeUi[] = []
  for (const si of inds) {
    const r = results[si.id]
    if (!usable(si, r, timeframe) || !r.trades) continue
    const off = wallLowerBound(bars, r.firstTime)
    for (const t of r.trades) {
      if (t.open) continue
      out.push({ ...t, entryBar: t.entryBar + off, exitBar: t.exitBar + off })
    }
  }
  if (out.length > 0) return out
  return trades.map((t) => ({
    ...t,
    entryBar: t.entryBar + scriptOffset,
    exitBar: t.exitBar + scriptOffset
  }))
}

const inputRows = (defs: InputDef[], value: (d: InputDef) => unknown) =>
  defs.map((d) => ({
    name: d.title ?? d.name,
    value: String(value(d)),
    kind: d.kind,
    group: d.group
  }))

export function reportMeta(
  symbolName: string,
  timeframe: number,
  inds: ScriptIndicator[],
  results: Results,
  consoleDefs: InputDef[],
  consoleValues: Record<string, number | string>
): ReportMeta {
  const base = { symbol: instrumentLabel(symbolName), timeframe }
  const key = dataKeyOf(symbolName, timeframe)
  for (const si of inds) {
    const r = results[si.id]
    if (!usable(si, r, key) || !r.trades) continue
    if (!r.trades.some((t) => !t.open)) continue
    return {
      ...base,
      title: si.title,
      inputs: inputRows(r.inputs ?? [], (d) => si.inputs[d.name] ?? d.def)
    }
  }
  return {
    ...base,
    title: 'Console script',
    inputs: inputRows(consoleDefs, (d) => consoleValues[d.name] ?? d.def)
  }
}
