import { useEffect, useRef } from 'react'
import type { Bar } from '@tradingplus/chart-engine'
import type { InputDef } from '@tradingplus/lang'
import { useStore } from '../state/store'
import type { PlotSeriesUi, ScriptIndicator, ScriptIndResult, TradeUi } from '../state/store'
import { columnsFor, disposeColumns } from '../bars/barColumns'
import { instrumentLabel, market } from '@tradingplus/data-adapters'
import { DEFAULT_CHART_ID } from '../state/chartId'
import { linkTail } from '../chart/overlayRuns'

interface Msg extends Partial<
  Pick<ScriptIndResult, 'draws' | 'shapes' | 'fills' | 'bgcolors' | 'alerts' | 'hlines'>
> {
  ok: boolean
  trades?: TradeUi[]
  openPos?: { id: string; dir: number; qty: number; entryBar: number; entryPrice: number } | null
  series?: PlotSeriesUi[]
  // > 0: series hold only the bars from this index on (stitch onto the previous result)
  tailFrom?: number
  overlay?: boolean
  inputs?: InputDef[]
  error?: string
}

// One worker per chart-attached script indicator, independent of the console panel. The worker
// runs in live mode, so while history is unchanged a tick re-runs only the forming bar; the full
// script re-runs only when its code/inputs change (new worker) or a candle closes.
function Runner({
  ind,
  bars,
  chartId,
  dataKey
}: {
  ind: ScriptIndicator
  bars: Bar[]
  chartId: string
  dataKey: string
}) {
  const barsRef = useRef(bars)
  barsRef.current = bars
  const dataKeyRef = useRef(dataKey)
  dataKeyRef.current = dataKey
  const inputsRef = useRef(ind.inputs)
  inputsRef.current = ind.inputs
  const runRef = useRef<() => void>(() => {})

  useEffect(() => {
    const worker = new Worker(new URL('../workers/plusscript.worker.ts', import.meta.url), {
      type: 'module'
    })
    let busy = false
    let again = false
    let firstTime = 0
    let lastSeq = 0
    let tracking = false
    let t0 = 0
    let lastFirst: number | null = null
    let lastLen = 0
    let runKey = dataKeyRef.current
    // set when a tail reply could not be stitched: the next run asks for the whole series
    let forceFull = true
    const setSt = (state: 'loading' | 'running' | 'done' | 'error', ms?: number) =>
      useStore.getState().setScriptIndStatus(ind.id, { state, ms })
    setSt('loading')
    const fail = (error: string) => {
      const st = useStore.getState()
      const prev = st.scriptIndResults[ind.id]
      console.error('script indicator failed:', ind.title, error)
      tracking = false
      setSt('error')
      st.setScriptIndResult(
        ind.id,
        prev ? { ...prev, error } : { series: [], firstTime, overlay: true, error }
      )
    }
    const run = () => {
      if (busy) {
        again = true
        return
      }
      const b = barsRef.current
      if (b.length === 0) return
      busy = true
      if (dataKeyRef.current !== runKey) forceFull = true
      runKey = dataKeyRef.current
      lastSeq = ++runSeqRef.current
      const cols = columnsFor(chartId, b)
      firstTime = b[0].rt ?? b[0].time
      if (lastFirst === null || cols.first !== lastFirst || Math.abs(b.length - lastLen) > 1) {
        tracking = true
        t0 = performance.now()
        setSt('running')
      }
      lastFirst = cols.first
      lastLen = b.length
      worker.postMessage({
        source: ind.source,
        live: true,
        rt0: b[0].rt ?? b[0].time,
        full: forceFull,
        tail: true,
        replay: useStore.getState().replay.active,
        inputs: inputsRef.current,
        syminfo: {
          ticker: instrumentLabel(useStore.getState().chartSymbol),
          mintick: market.tickSize(useStore.getState().chartSymbol)
        },
        // Columns are over-allocated (geometric growth): send exactly b.length bars, or the script would run on trailing zero bars.
        data: {
          time: cols.time.subarray(0, b.length),
          open: cols.open.subarray(0, b.length),
          high: cols.high.subarray(0, b.length),
          low: cols.low.subarray(0, b.length),
          close: cols.close.subarray(0, b.length),
          volume: cols.volume.subarray(0, b.length)
        }
      })
    }
    worker.onmessage = (e: MessageEvent<Msg>) => {
      if (lastSeq !== runSeqRef.current) {
        // Stale reply: a newer run superseded this one. Mark idle and pick up any
        // queued request, but never apply the outdated result.
        busy = false
        if (again) {
          again = false
          run()
        }
        return
      }
      busy = false
      if (e.data.ok) {
        let series = e.data.series ?? []
        const from = e.data.tailFrom ?? 0
        if (from > 0) {
          const prev = useStore.getState().scriptIndResults[ind.id]
          const ok =
            !!prev &&
            !prev.error &&
            prev.firstTime === firstTime &&
            prev.dataKey === runKey &&
            prev.series.length === series.length &&
            prev.series.every((p) => p.values.length >= from)
          if (!prev || !ok) {
            // cannot stitch: ask for a full reply and drop this one
            forceFull = true
            again = true
          } else {
            series = series.map((s, i) => {
              const p = prev.series[i]
              const values = new Float64Array(from + s.values.length)
              for (let j = 0; j < from; j++) values[j] = p.values[j]
              values.set(s.values as Float64Array, from)
              linkTail(values, p.values as object, from)
              let colors: string[] | undefined
              if (s.colors || p.colors) {
                colors = new Array<string>(values.length)
                for (let j = 0; j < from; j++) colors[j] = p.colors?.[j] as string
                s.colors?.forEach((c, j) => (colors![from + j] = c))
              }
              return { ...s, values, colors }
            })
          }
        } else forceFull = false
        if (from > 0 && forceFull) {
          if (again) {
            again = false
            run()
          }
          return
        }
        if (tracking) {
          tracking = false
          setSt('done', Math.round(performance.now() - t0))
        }
        const trades: TradeUi[] = [...(e.data.trades ?? [])]
        const op = e.data.openPos
        const lastBar = barsRef.current[lastLen - 1]
        if (op && lastBar) {
          trades.push({
            id: op.id,
            dir: op.dir,
            qty: op.qty,
            entryBar: op.entryBar,
            entryPrice: op.entryPrice,
            exitBar: lastLen - 1,
            exitPrice: lastBar.close,
            pnl: (lastBar.close - op.entryPrice) * op.dir * op.qty,
            open: true
          })
        }
        useStore.getState().setScriptIndResult(ind.id, {
          trades,
          series,
          dataKey: runKey,
          bars: lastLen,
          firstTime,
          overlay: e.data.overlay ?? true,
          inputs: e.data.inputs ?? [],
          draws: e.data.draws ?? [],
          shapes: e.data.shapes ?? [],
          fills: e.data.fills ?? [],
          bgcolors: e.data.bgcolors ?? [],
          alerts: e.data.alerts ?? [],
          hlines: e.data.hlines ?? []
        })
      } else {
        fail(e.data.error ?? 'unknown error')
      }
      if (again) {
        again = false
        run()
      }
    }
    worker.onerror = (ev) => {
      busy = false
      fail(ev.message || 'worker failed to load')
    }
    runRef.current = run
    run()
    return () => {
      worker.terminate()
      runRef.current = () => {}
    }
  }, [ind.id, ind.source, ind.inputs, chartId])

  // Throttle tick bursts: a chart that ticks 100x/s collapses into 1 script run per
  // 16ms window. Leading-edge throttle: the first change in a window schedules the run;
  // later changes piggyback on the Runner's busy/again coalescing. Trailing debounce
  // here would starve the worker when bars change faster than 16ms (fast replay), which
  // shows up as an indicator that lags behind and then snaps to position.
  const tickTimerRef = useRef(0)
  // Monotonic run sequence: a late reply from a superseded run must never overwrite the
  // fresh result, or the overlay flickers back to old positions after the new data lands.
  const runSeqRef = useRef(0)
  useEffect(() => {
    if (tickTimerRef.current) return
    tickTimerRef.current = window.setTimeout(() => {
      tickTimerRef.current = 0
      runRef.current()
    }, 16)
    // Do not clear on every bars change: that would revert to a trailing debounce and
    // starve the worker under a fast stream of bar updates. The worker effect handles
    // teardown by resetting runRef to a no-op, so a late timer is harmless.
  }, [bars])

  return null
}

export function ScriptIndicatorRunners({
  bars,
  chartId = DEFAULT_CHART_ID,
  dataKey = ''
}: {
  bars: Bar[]
  chartId?: string
  dataKey?: string
}) {
  const all = useStore((s) => s.scriptIndicators)
  useEffect(() => () => disposeColumns(chartId), [chartId])
  return (
    <>
      {all
        .filter((i) => !i.hidden && (i.chartId ?? DEFAULT_CHART_ID) === chartId)
        .map((i) => (
          <Runner key={i.id} ind={i} bars={bars} chartId={chartId} dataKey={dataKey} />
        ))}
    </>
  )
}
