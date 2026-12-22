/// <reference lib="webworker" />

import { runBacktest, evaluate, rank, sliceData, summary } from '@tradingplus/backtester'
import type { OnceResult, WindowResult, WorkerTask } from './optimizerTypes'

// Optimizer pool worker: evaluates parameter combinations on the data it is handed. Pure and
// deterministic; the pool on the main thread merges and ranks the results.
self.onmessage = (e: MessageEvent<{ id: number; task: WorkerTask }>) => {
  const { id, task } = e.data
  try {
    if (task.kind === 'eval') {
      const result = evaluate(task.source, task.data, task.combos, task.by, task.minTrades)
      self.postMessage({ id, ok: true, result })
    } else if (task.kind === 'once') {
      const r = runBacktest(task.source, task.data, { inputs: task.inputs })
      if (!r.ok || !r.metrics) throw new Error(r.error ?? 'run failed')
      const result: OnceResult = { metrics: summary(r.metrics) }
      self.postMessage({ id, ok: true, result })
    } else {
      const n = task.data.close.length
      const train = sliceData(task.data, 0, task.trainBars)
      const best = rank(evaluate(task.source, train, task.combos, task.by, task.minTrades))[0]
      let result: WindowResult | null = null
      if (best) {
        const te = runBacktest(task.source, sliceData(task.data, task.trainBars, n), {
          inputs: best.inputs
        })
        if (!te.ok || !te.metrics) throw new Error(te.error ?? 'run failed')
        result = { inputs: best.inputs, train: best.metrics, test: summary(te.metrics) }
      }
      self.postMessage({ id, ok: true, result })
    }
  } catch (err) {
    self.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) })
  }
}
