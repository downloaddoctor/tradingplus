import { useCallback, useEffect, useMemo, useRef } from 'react'
import type { Bar } from '@tradingplus/chart-engine'
import { useStore } from '../state/store'
import { DEFAULT_CHART_ID as CHART_ID } from '../state/chartId'
import * as nav from '../script/navSources'
import { wallLowerBound } from '../script/scriptIndicatorOverlays'

type S = ReturnType<typeof useStore.getState>

interface Deps {
  displayBars: Bar[]
  symbolName: string
  timeframe: number
  dataKey: string
  scriptOffset: number
  scriptHidden: boolean
  scriptIndicators: S['scriptIndicators']
  scriptIndResults: S['scriptIndResults']
  alerts: S['alerts']
  draws: S['draws']
  trades: S['trades']
  onReportStart: () => void
}

// Navigator sources (labels/alerts/trades), alert toast sources and the strategy report source/meta, derived from script results.
// Auto-opens the report when a strategy starts producing trades (0 -> >0 only, so a manual close is never overridden).
export function useNavSources(d: Deps) {
  const { displayBars, symbolName, timeframe, dataKey, scriptOffset, scriptHidden } = d
  const { scriptIndicators, scriptIndResults, alerts, draws, trades } = d
  const labelSources = useMemo(
    () =>
      nav.labelSources(
        displayBars,
        draws,
        scriptHidden,
        scriptOffset,
        scriptIndicators,
        scriptIndResults,
        dataKey
      ),
    [displayBars, draws, scriptHidden, scriptOffset, scriptIndicators, scriptIndResults, dataKey]
  )
  const alertToastSources = useMemo(() => {
    // scriptHidden only mutes the console script; indicator alerts stay active
    const out: {
      id: string
      ready: boolean
      alerts: { bar: number; title: string }[]
      offset: number
    }[] = [{ id: 'console', ready: true, alerts: scriptHidden ? [] : alerts, offset: scriptOffset }]
    for (const si of scriptIndicators) {
      if (si.hidden || (si.chartId ?? CHART_ID) !== CHART_ID) continue
      const r = scriptIndResults[si.id]
      if (!r || (r.dataKey !== undefined && r.dataKey !== dataKey)) {
        out.push({ id: si.id, ready: false, alerts: [], offset: 0 })
        continue
      }
      // the result must sit on the bars on screen: right after an interval change the bars can still be the old
      // step's while dataKey is already new, and a baseline taken then would toast the whole new history
      const offset = wallLowerBound(displayBars, r.firstTime)
      if ((displayBars[offset]?.rt ?? displayBars[offset]?.time) !== r.firstTime) {
        out.push({ id: si.id, ready: false, alerts: [], offset: 0 })
        continue
      }
      out.push({ id: si.id, ready: true, alerts: r.alerts ?? [], offset })
    }
    return out
    // displayBars changes identity every tick; the offsets only move when bars are added or prepended.
  }, [
    scriptHidden,
    alerts,
    scriptOffset,
    scriptIndicators,
    scriptIndResults,
    timeframe,
    symbolName,
    displayBars.length,
    displayBars[0]?.time
  ])
  const barTime = useCallback(
    (idx: number): number | null => {
      if (displayBars.length < 2 || !Number.isFinite(idx)) return null
      const step = displayBars[1].time - displayBars[0].time
      const last = displayBars.length - 1
      const b = displayBars[Math.min(last, Math.max(0, idx))]
      return b.time + (idx > last ? (idx - last) * step : 0)
    },
    [displayBars]
  )
  const alertSources = useMemo(
    () =>
      nav.alertSources(
        displayBars,
        alerts,
        scriptHidden,
        scriptOffset,
        scriptIndicators,
        scriptIndResults,
        dataKey
      ),
    [alerts, displayBars, scriptHidden, scriptOffset, scriptIndicators, scriptIndResults, dataKey]
  )
  const tradeSources = useMemo(
    () =>
      nav.tradeSources(
        displayBars,
        trades,
        scriptOffset,
        scriptIndicators,
        scriptIndResults,
        dataKey
      ),
    [trades, scriptOffset, scriptIndicators, scriptIndResults, dataKey, displayBars]
  )
  // closed trades of visible script indicators (else the console run)
  const reportTrades = useMemo(
    () =>
      nav.reportTrades(
        displayBars,
        trades,
        scriptOffset,
        scriptIndicators,
        scriptIndResults,
        dataKey
      ),
    [scriptIndicators, scriptIndResults, dataKey, displayBars, trades, scriptOffset]
  )
  // title and inputs of the same source that feeds reportTrades
  const consoleInputDefs = useStore((s) => s.inputDefs)
  const consoleInputValues = useStore((s) => s.inputValues)
  const reportMeta = useMemo(
    () =>
      nav.reportMeta(
        symbolName,
        timeframe,
        scriptIndicators,
        scriptIndResults,
        consoleInputDefs,
        consoleInputValues
      ),
    [
      scriptIndicators,
      scriptIndResults,
      timeframe,
      symbolName,
      consoleInputDefs,
      consoleInputValues
    ]
  )
  const prevReportCount = useRef(0)
  const startRef = useRef(d.onReportStart)
  startRef.current = d.onReportStart
  useEffect(() => {
    if (prevReportCount.current === 0 && reportTrades.length > 0) startRef.current()
    prevReportCount.current = reportTrades.length
  }, [reportTrades])
  return {
    labelSources,
    alertToastSources,
    alertSources,
    tradeSources,
    reportTrades,
    reportMeta,
    barTime
  }
}
