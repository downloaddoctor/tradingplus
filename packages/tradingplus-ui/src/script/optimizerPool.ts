import OptimizerWorker from '../workers/optimizer.worker?worker'
import type { SeriesData } from '@tradingplus/lang'
import { pickCombos, rank, sliceData, splitTrainTest } from '@tradingplus/backtester'
import type { Grid, Params, Scored, ScoreKey, Summary, WalkWindow } from '@tradingplus/backtester'
import type { OnceResult, WindowResult, WorkerTask } from '../workers/optimizerTypes'

export type { Grid, Params, ScoreKey, Summary }

export interface OptimizeConfig {
  source: string
  data: SeriesData
  grid: Grid
  mode: 'sweep' | 'walk'
  by: ScoreKey
  minTrades: number
  samples?: number
  seed: number
  trainFrac: number
  trainBars: number
  testBars: number
  workers: number
}

export interface OptimizeOutcome {
  mode: 'sweep' | 'walk'
  combos: number
  ms: number
  top: Scored[]
  best?: { inputs: Params; train: Summary; holdout: Summary }
  windows?: WalkWindow[]
  oos?: { trades: number; netPnl: number; winRate: number; profitableWindows: number }
}

export interface OptimizeJob {
  promise: Promise<OptimizeOutcome>
  cancel: () => void
}

/**
 * Parameter optimization on a pool of Web Workers (one per core, capped by the caller).
 * Sweep: tune on the train split only, score the holdout once for the single best candidate.
 * Walk: rolling windows are tuned and traded out-of-sample in parallel.
 */
export function startOptimize(
  cfg: OptimizeConfig,
  onProgress: (done: number, total: number) => void
): OptimizeJob {
  const workers: Worker[] = []
  let rejectOuter: (e: Error) => void = () => {}
  const kill = (): void => {
    for (const w of workers) w.terminate()
    workers.length = 0
  }

  function runTasks<R>(tasks: WorkerTask[], base: number, total: number): Promise<R[]> {
    return new Promise<R[]>((resolve, reject) => {
      const results = new Array<R>(tasks.length)
      if (tasks.length === 0) {
        resolve(results)
        return
      }
      let next = 0
      let done = 0
      const count = Math.max(1, Math.min(cfg.workers, tasks.length))
      const feed = (w: Worker): void => {
        if (next >= tasks.length) return
        const id = next++
        w.postMessage({ id, task: tasks[id] })
      }
      for (let i = 0; i < count; i++) {
        const w = new OptimizerWorker()
        workers.push(w)
        w.onmessage = (
          e: MessageEvent<{ id: number; ok: boolean; result?: R; error?: string }>
        ) => {
          const m = e.data
          if (!m.ok) {
            kill()
            reject(new Error(m.error ?? 'worker failed'))
            return
          }
          results[m.id] = m.result as R
          done++
          onProgress(base + done, total)
          if (done === tasks.length) {
            // idle workers keep their heap and a copy of the candles until terminated
            kill()
            resolve(results)
          } else feed(w)
        }
        w.onerror = (e) => {
          kill()
          reject(new Error(e.message || 'worker failed'))
        }
        feed(w)
      }
    })
  }

  async function run(): Promise<OptimizeOutcome> {
    const t0 = Date.now()
    const { source, data, grid, by, minTrades } = cfg
    const combos = pickCombos(grid, { samples: cfg.samples, seed: cfg.seed })
    if (cfg.mode === 'sweep') {
      const { train, test } = splitTrainTest(data, cfg.trainFrac)
      const size = Math.max(1, Math.ceil(combos.length / (cfg.workers * 4)))
      const tasks: WorkerTask[] = []
      for (let i = 0; i < combos.length; i += size) {
        tasks.push({
          kind: 'eval',
          source,
          data: train,
          combos: combos.slice(i, i + size),
          by,
          minTrades
        })
      }
      const total = tasks.length + 1
      const parts = await runTasks<Scored[]>(tasks, 0, total)
      const ranked = rank(parts.flat())
      const out: OptimizeOutcome = {
        mode: 'sweep',
        combos: combos.length,
        ms: 0,
        top: ranked.slice(0, 10)
      }
      const best = ranked[0]
      if (best && best.score !== null) {
        const [h] = await runTasks<OnceResult>(
          [{ kind: 'once', source, data: test, inputs: best.inputs }],
          tasks.length,
          total
        )
        out.best = { inputs: best.inputs, train: best.metrics, holdout: h.metrics }
      }
      out.ms = Date.now() - t0
      return out
    }
    const n = data.close.length
    const starts: number[] = []
    for (let s = 0; s + cfg.trainBars + cfg.testBars <= n; s += cfg.testBars) starts.push(s)
    const tasks: WorkerTask[] = starts.map((s) => ({
      kind: 'window',
      source,
      data: sliceData(data, s, s + cfg.trainBars + cfg.testBars),
      trainBars: cfg.trainBars,
      combos,
      by,
      minTrades
    }))
    const res = await runTasks<WindowResult | null>(tasks, 0, tasks.length)
    const windows: WalkWindow[] = []
    res.forEach((r, i) => {
      if (!r) return
      const s = starts[i]
      windows.push({
        trainFrom: s,
        trainTo: s + cfg.trainBars,
        testTo: s + cfg.trainBars + cfg.testBars,
        inputs: r.inputs,
        train: r.train,
        test: r.test
      })
    })
    const trades = windows.reduce((a, w) => a + w.test.trades, 0)
    const wins = windows.reduce((a, w) => a + (w.test.winRate / 100) * w.test.trades, 0)
    return {
      mode: 'walk',
      combos: combos.length,
      ms: Date.now() - t0,
      top: [],
      windows,
      oos: {
        trades,
        netPnl: windows.reduce((a, w) => a + w.test.netPnl, 0),
        winRate: trades ? (wins / trades) * 100 : 0,
        profitableWindows: windows.filter((w) => w.test.netPnl > 0).length
      }
    }
  }

  const promise = new Promise<OptimizeOutcome>((resolve, reject) => {
    rejectOuter = reject
    run().then(resolve, reject)
  })
  return {
    promise,
    cancel: () => {
      kill()
      rejectOuter(new Error('cancelled'))
    }
  }
}
