import { useEffect, useMemo, useRef, useState } from 'react'
import type { MutableRefObject } from 'react'
import type { Bar } from '@tradingplus/chart-engine'
import type { SeriesData } from '@tradingplus/lang'
import { instrumentLabel, market } from '@tradingplus/data-adapters'
import { useStore } from '../state/store'
import { PARTIAL_WARMUP, STATEFUL_RE, mergePartial } from '../script/scriptMergePartial'
import type { ScriptResult } from '../script/scriptMergePartial'

// Elapsed time with at most three digits: 123ms, 1.23s, 12.3s, 123s.
function fmtElapsed(ms: number): string {
  if (ms < 1000) return Math.min(999, Math.round(ms)) + 'ms'
  const s = ms / 1000
  return (s < 10 ? s.toFixed(2) : s < 100 ? s.toFixed(1) : String(Math.round(s))) + 's'
}

/**
 * Owns the script worker: runs, partial re-runs, stop and the automatic re-runs.
 * attachRef is called after every successful run.
 */
export function useScriptRunner(bars: Bar[], attachRef: MutableRefObject<() => void>) {
  const running = useStore((s) => s.running)
  const setRunning = useStore((s) => s.setRunning)
  const appendConsole = useStore((s) => s.appendConsole)
  const appendConsoleMany = useStore((s) => s.appendConsoleMany)
  const clearConsole = useStore((s) => s.clearConsole)
  const setHlines = useStore((s) => s.setHlines)
  const setSeries = useStore((s) => s.setSeries)
  const setBgcolors = useStore((s) => s.setBgcolors)
  const setFills = useStore((s) => s.setFills)
  const setAlerts = useStore((s) => s.setAlerts)
  const setTrades = useStore((s) => s.setTrades)
  const setOpenTrade = useStore((s) => s.setOpenTrade)
  const setShapes = useStore((s) => s.setShapes)
  const setDraws = useStore((s) => s.setDraws)
  const setScriptOverlay = useStore((s) => s.setScriptOverlay)
  const setInputDefs = useStore((s) => s.setInputDefs)
  const inputValues = useStore((s) => s.inputValues)
  const liveMode = useStore((s) => s.liveMode)
  const runRef = useRef<() => void>(() => {})
  const pendingRef = useRef(false)
  const firstInputs = useRef(true)
  // Auto re-runs (live, replay, inputs, history) only happen after the user ran the script once.
  const hasRun = useRef(false)

  const workerRef = useRef<Worker | null>(null)
  const startTimeRef = useRef(0)
  const ranLenRef = useRef(0)
  const lastRunRef = useRef<{
    len: number
    first: number
    last: number
    key: string
    msg: ScriptResult
  } | null>(null)
  const runInfoRef = useRef<{ len: number; first: number; last: number; key: string } | null>(null)
  const partialRef = useRef<{ k: number; w: number } | null>(null)
  const [status, setStatus] = useState('idle')

  // The script sees a flat candle series; the UI slices it to the latest
  // 5000 bars before passing it down.
  const seriesData = useMemo<SeriesData>(() => {
    const n = bars.length
    const time = new Float64Array(n)
    const open = new Float64Array(n)
    const high = new Float64Array(n)
    const low = new Float64Array(n)
    const close = new Float64Array(n)
    const volume = new Float64Array(n)
    for (let i = 0; i < n; i++) {
      const b = bars[i]
      time[i] = b.rt ?? b.time
      open[i] = b.open
      high[i] = b.high
      low[i] = b.low
      close[i] = b.close
      volume[i] = b.volume ?? 0
    }
    return { time, open, high, low, close, volume }
  }, [bars])

  const createWorker = () => {
    const worker = new Worker(new URL('../workers/plusscript.worker.ts', import.meta.url), {
      type: 'module'
    })
    worker.onmessage = (e: MessageEvent<ScriptResult>) => {
      setRunning(false)
      const elapsed = fmtElapsed(performance.now() - startTimeRef.current)
      let msg = e.data
      const part = partialRef.current
      partialRef.current = null
      if (msg.ok && part) {
        const prev = lastRunRef.current?.msg
        const merged = prev ? mergePartial(prev, msg, part.k, part.w) : null
        if (!merged) {
          // cannot stitch safely: fall back to a full run
          lastRunRef.current = null
          setStatus('re-running…')
          window.setTimeout(() => runRef.current(), 50)
          return
        }
        msg = merged
      }
      if (msg.ok) {
        hasRun.current = true
        if (runInfoRef.current) lastRunRef.current = { ...runInfoRef.current, msg }
        if (msg.output) {
          appendConsoleMany(msg.output)
        }
        setHlines(msg.hlines ?? [])
        setBgcolors(msg.bgcolors ?? [])
        setFills(msg.fills ?? [])
        setAlerts(msg.alerts ?? [])
        {
          const op = msg.openPos
          const lastBar = bars[bars.length - 1]
          if (op && lastBar) {
            setOpenTrade({
              id: op.id,
              dir: op.dir,
              qty: op.qty,
              entryBar: op.entryBar,
              entryPrice: op.entryPrice,
              exitBar: bars.length - 1,
              exitPrice: lastBar.close,
              pnl: (lastBar.close - op.entryPrice) * op.dir * op.qty,
              open: true
            })
          } else setOpenTrade(null)
        }
        setTrades(msg.trades ?? [])
        if (msg.trades && msg.trades.length > 0) {
          const net = msg.trades.reduce((a, t) => a + t.pnl, 0)
          const wins = msg.trades.filter((t) => t.pnl > 0).length
          appendConsole(
            `trades: ${msg.trades.length}, net pnl ${net.toFixed(2)}, win rate ${((wins / msg.trades.length) * 100).toFixed(1)}%`
          )
        }
        setShapes(msg.shapes ?? [])
        setDraws(msg.draws ?? [])
        setScriptOverlay(msg.overlay ?? true)
        // alert markers refresh with every run
        if (msg.alerts && msg.alerts.length > 0) {
          const last = msg.alerts[msg.alerts.length - 1]
          appendConsole(`alerts: ${msg.alerts.length} (last: '${last.title}' at bar ${last.bar})`)
        }
        setSeries(msg.series ?? [])
        useStore.getState().setScriptBarCount(ranLenRef.current)
        setInputDefs(msg.inputs ?? [])
        setStatus(elapsed)
        // Run = add to chart: the successful script becomes (or updates) a chart indicator.
        attachRef.current()
      } else {
        appendConsole('Error: ' + (msg.error ?? 'unknown error'))
        setStatus('err ' + elapsed)
      }
      if (pendingRef.current) {
        pendingRef.current = false
        runRef.current()
      }
    }
    worker.onmessageerror = () => {
      setRunning(false)
      appendConsole('Worker error: result could not be received')
      setStatus('failed')
    }
    worker.onerror = (e) => {
      setRunning(false)
      appendConsole(
        'Worker error: ' + (e.message || 'worker failed to load') + ' ' + (e.filename ?? '')
      )
      setStatus('failed')
    }
    return worker
  }

  // Mount the worker once for the lifetime of the panel.
  useEffect(() => {
    setRunning(false)
    const worker = createWorker()
    workerRef.current = worker
    return () => {
      worker.terminate()
      workerRef.current = null
      setRunning(false)
    }
  }, [])

  const runScript = () => {
    const w = workerRef.current
    if (!w) return
    if (running) {
      pendingRef.current = true
      return
    }
    clearConsole()
    // Keep the previous plots on screen while live/replay re-runs so the indicator never blanks.
    if (!liveMode && !useStore.getState().replay.active) {
      setHlines([])
    }
    startTimeRef.current = performance.now()
    setRunning(true)
    setStatus('running…')
    ranLenRef.current = bars.length
    const script = useStore.getState().script
    const key = script + '\u0000' + JSON.stringify(inputValues)
    const prev = lastRunRef.current
    const k = prev ? bars.length - prev.len : 0
    const canPartial =
      !!prev &&
      !liveMode &&
      !STATEFUL_RE.test(script) &&
      prev.key === key &&
      k > 0 &&
      prev.len > PARTIAL_WARMUP &&
      k + PARTIAL_WARMUP < bars.length &&
      bars[bars.length - 1].time === prev.last &&
      bars[bars.length - prev.len].time === prev.first &&
      !prev.msg.draws?.length &&
      !prev.msg.trades?.length
    runInfoRef.current = {
      len: bars.length,
      first: bars[0]?.time ?? 0,
      last: bars[bars.length - 1]?.time ?? 0,
      key
    }
    partialRef.current = canPartial ? { k, w: PARTIAL_WARMUP } : null
    let data = seriesData
    if (canPartial) {
      const n = k + PARTIAL_WARMUP
      const cut = (a: ArrayLike<number>) => (a as Float64Array).subarray(0, n)
      data = {
        time: cut(seriesData.time),
        open: cut(seriesData.open),
        high: cut(seriesData.high),
        low: cut(seriesData.low),
        close: cut(seriesData.close),
        volume: cut(seriesData.volume)
      }
    }
    w.postMessage({
      source: script,
      data,
      live: liveMode,
      inputs: inputValues,
      syminfo: {
        ticker: instrumentLabel(useStore.getState().chartSymbol),
        mintick: market.tickSize(useStore.getState().chartSymbol)
      }
    })
  }
  runRef.current = runScript

  // Live mode: every time the latest bar changes (new tick), re-run the script so
  // indicators follow the forming bar in realtime.
  useEffect(() => {
    if (liveMode && hasRun.current) runRef.current()
  }, [liveMode, seriesData])

  // Replay: re-run the script as the replay cursor moves (and once more when replay exits).
  const replayActive = useStore((s) => s.replay.active)
  const replayWas = useRef(false)
  useEffect(() => {
    if (!hasRun.current) return
    if (!replayActive && !replayWas.current) return
    replayWas.current = replayActive
    const st = useStore.getState()
    if (st.series.length === 0 && st.inputDefs.length === 0) return
    // No debounce: a debounce restarts on every bar and starves while playing fast.
    // runScript already coalesces: if a run is in flight it queues exactly one re-run.
    runRef.current()
  }, [replayActive, seriesData])

  // Editing an input value re-runs the script with the override applied.
  useEffect(() => {
    if (firstInputs.current) {
      firstInputs.current = false
      return
    }
    if (hasRun.current) runRef.current()
  }, [inputValues])

  // The script window grew (older history in view): re-run so indicator values cover it.
  const prevSeriesRef = useRef(seriesData)
  useEffect(() => {
    if (prevSeriesRef.current === seriesData) return
    prevSeriesRef.current = seriesData
    const st = useStore.getState()
    if (!hasRun.current || liveMode || st.replay.active) return
    const id = window.setTimeout(() => runRef.current(), 350)
    return () => window.clearTimeout(id)
  }, [seriesData, liveMode])

  const stopScript = () => {
    const old = workerRef.current
    if (!old || !running) return
    // Terminating and recreating the worker aborts the running script.
    old.terminate()
    workerRef.current = createWorker()
    pendingRef.current = false
    setRunning(false)
    setHlines([])
    setStatus('stopped')
    appendConsole('Execution stopped.')
  }

  return { running, status, runScript, stopScript, hasRun }
}
