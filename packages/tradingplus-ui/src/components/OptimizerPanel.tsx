import { fieldFull } from './Field'
import { SMALL_BTN } from './uniform'
import { fixed, signed } from '../trading/format'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Bar } from '@tradingplus/chart-engine'
import { Dropdown } from './Dropdown'
import type { InputDef, SeriesData } from '@tradingplus/lang'
import { useStore } from '../state/store'
import { startOptimize } from '../script/optimizerPool'
import type {
  Grid,
  OptimizeJob,
  OptimizeOutcome,
  Params,
  ScoreKey,
  Summary
} from '../script/optimizerPool'

interface Row {
  on: boolean
  from: number
  to: number
  step: number
}

const SCORES: ScoreKey[] = ['netPnl', 'sharpe', 'sortino', 'profitFactor', 'winRate', 'avgTrade']
const MAX_VALUES = 60
const field = fieldFull(true)
const smallBtn = SMALL_BTN + ' py-1'

type Bounds = { min?: number; max?: number; step?: number }

function toSeries(bars: Bar[], n: number): SeriesData {
  const s = bars.slice(Math.max(0, bars.length - n))
  return {
    time: s.map((b) => b.rt ?? b.time),
    open: s.map((b) => b.open),
    high: s.map((b) => b.high),
    low: s.map((b) => b.low),
    close: s.map((b) => b.close),
    volume: s.map((b) => b.volume ?? 0)
  }
}

// Sweep range centred on the input's default (half to double), clamped to its min/max.
function defaultRow(d: InputDef, idx: number): Row {
  const b = d as unknown as Bounds
  const d0 = Number(d.def)
  const isInt = d.kind === 'int'
  let from = d0 > 0 ? d0 / 2 : d0 < 0 ? d0 * 2 : 0
  let to = d0 > 0 ? d0 * 2 : d0 < 0 ? d0 / 2 : 1
  if (typeof b.min === 'number') from = Math.max(from, b.min)
  if (typeof b.max === 'number') to = Math.min(to, b.max)
  if (isInt) {
    from = Math.round(from)
    to = Math.max(from + 1, Math.round(to))
  }
  const step =
    typeof b.step === 'number' && b.step > 0
      ? b.step
      : isInt
        ? Math.max(1, Math.round((to - from) / 5))
        : Math.max(0.0001, +((to - from) / 5).toFixed(4))
  return { on: idx < 2, from, to, step }
}

function valuesOf(r: Row, kind: string): number[] {
  const out: number[] = []
  if (!(r.step > 0) || r.to < r.from) return out
  for (let v = r.from; v <= r.to + 1e-9 && out.length < MAX_VALUES; v += r.step) {
    const x = kind === 'int' ? Math.round(v) : +v.toFixed(6)
    if (out[out.length - 1] !== x) out.push(x)
  }
  return out
}

const fmt = (n: number): string => signed(n)
const f2 = (n: number | null): string => (n === null ? '—' : fixed(n))
const paramText = (p: Params): string =>
  Object.entries(p)
    .map(([k, v]) => k + '=' + v)
    .join(', ')

function Stats({ title, s }: { title: string; s: Summary }) {
  return (
    <div className="rounded-md border border-border p-2 text-[11px]">
      <div className="mb-1 text-[10px] uppercase text-muted">{title}</div>
      <div className="flex justify-between">
        <span className="text-muted">Net P&amp;L</span>
        <span className={s.netPnl >= 0 ? 'text-up' : 'text-down'}>{fmt(s.netPnl)}</span>
      </div>
      <div className="flex justify-between">
        <span className="text-muted">Trades / win</span>
        <span className="text-fg">
          {s.trades} / {s.winRate.toFixed(0)}%
        </span>
      </div>
      <div className="flex justify-between">
        <span className="text-muted">Sharpe / PF</span>
        <span className="text-fg">
          {f2(s.sharpe)} / {f2(s.profitFactor)}
        </span>
      </div>
      <div className="flex justify-between">
        <span className="text-muted">Max DD</span>
        <span className="text-down">-{s.maxDrawdown.toFixed(2)}</span>
      </div>
    </div>
  )
}

/** Parameter optimizer: grid or seeded random search, train/holdout split or walk-forward, on a worker pool. */
export function OptimizerPanel({ bars }: { bars: Bar[] }) {
  const script = useStore((s) => s.script)
  const defs = useStore((s) => s.inputDefs)
  const setInputValue = useStore((s) => s.setInputValue)
  const numDefs = useMemo(() => defs.filter((d) => d.kind === 'int' || d.kind === 'float'), [defs])
  const [rows, setRows] = useState<Record<string, Row>>({})
  const [mode, setMode] = useState<'sweep' | 'walk'>('sweep')
  const [by, setBy] = useState<ScoreKey>('netPnl')
  const [barsN, setBarsN] = useState(5000)
  const [trainPct, setTrainPct] = useState(70)
  const [trainBars, setTrainBars] = useState(1500)
  const [testBars, setTestBars] = useState(500)
  const [samples, setSamples] = useState(0)
  const [seed, setSeed] = useState(1)
  const [minTrades, setMinTrades] = useState(5)
  const [progress, setProgress] = useState<[number, number] | null>(null)
  const [out, setOut] = useState<OptimizeOutcome | null>(null)
  const [err, setErr] = useState('')
  const jobRef = useRef<OptimizeJob | null>(null)
  useEffect(() => () => jobRef.current?.cancel(), [])

  const rowOf = (d: InputDef, i: number): Row => rows[d.name] ?? defaultRow(d, i)
  const patch = (d: InputDef, i: number, p: Partial<Row>): void =>
    setRows((r) => ({ ...r, [d.name]: { ...rowOf(d, i), ...p } }))

  const grid: Grid = {}
  numDefs.forEach((d, i) => {
    const r = rowOf(d, i)
    if (!r.on) return
    const v = valuesOf(r, d.kind)
    if (v.length) grid[d.name] = v
  })
  const keys = Object.keys(grid)
  const total = keys.length ? keys.reduce((a, k) => a * grid[k].length, 1) : 0
  const used = samples > 0 ? Math.min(samples, total) : total
  const running = progress !== null

  const run = (): void => {
    if (!script.trim()) return setErr('The console script is empty.')
    if (keys.length === 0) return setErr('Tick at least one input to sweep.')
    if (bars.length < 50) return setErr('Not enough bars loaded.')
    setErr('')
    setOut(null)
    setProgress([0, 1])
    const job = startOptimize(
      {
        source: script,
        data: toSeries(bars, barsN),
        grid,
        mode,
        by,
        minTrades,
        samples: samples > 0 ? samples : undefined,
        seed,
        trainFrac: trainPct / 100,
        trainBars,
        testBars,
        workers: Math.max(1, Math.min(8, navigator.hardwareConcurrency || 4))
      },
      (d, t) => setProgress([d, t])
    )
    jobRef.current = job
    job.promise
      .then((r) => {
        setOut(r)
        setProgress(null)
      })
      .catch((e: unknown) => {
        const msg = e instanceof Error ? e.message : String(e)
        if (msg !== 'cancelled') setErr(msg)
        setProgress(null)
      })
  }

  const apply = (p: Params): void => {
    for (const [k, v] of Object.entries(p)) setInputValue(k, v)
  }

  const num = (v: number, set: (n: number) => void, min = 0) => (
    <input
      type="number"
      min={min}
      value={v}
      onChange={(e) => {
        const n = Number(e.target.value)
        if (Number.isFinite(n)) set(Math.max(min, n))
      }}
      className={field}
    />
  )
  const label = (t: string) => <div className="mb-0.5 text-[10px] uppercase text-muted">{t}</div>

  return (
    <div className="flex flex-col gap-2">
      <p className="text-[11px] text-muted">
        Optimizes the console script. Run it once first so its inputs appear here.
      </p>
      {numDefs.length === 0 && (
        <p className="text-xs text-muted">No numeric inputs (input.int / input.float) found.</p>
      )}
      {numDefs.map((d, i) => {
        const r = rowOf(d, i)
        return (
          <div key={d.name} className="rounded-md border border-border p-2">
            <label className="flex items-center gap-2 text-[11px] text-fg">
              <input
                type="checkbox"
                className="op-check"
                checked={r.on}
                onChange={(e) => patch(d, i, { on: e.target.checked })}
              />
              <span className="truncate">{d.name}</span>
              <span className="ml-auto text-muted">now {String(d.def)}</span>
            </label>
            {r.on && (
              <div className="mt-1 grid grid-cols-3 gap-1">
                <div>
                  {label('From')}
                  {num(r.from, (n) => patch(d, i, { from: n }), -1e9)}
                </div>
                <div>
                  {label('To')}
                  {num(r.to, (n) => patch(d, i, { to: n }), -1e9)}
                </div>
                <div>
                  {label('Step')}
                  {num(r.step, (n) => patch(d, i, { step: n }), 0.0001)}
                </div>
              </div>
            )}
          </div>
        )
      })}
      <div className="grid grid-cols-2 gap-1">
        <div>
          {label('Mode')}
          <Dropdown
            value={mode as string}
            onChange={(v) => setMode(v as 'sweep' | 'walk')}
            className={field}
            variant="bare"
            options={[
              { value: 'sweep', label: 'Train / holdout' },
              { value: 'walk', label: 'Walk-forward' }
            ]}
          />
        </div>
        <div>
          {label('Score by')}
          <Dropdown
            value={by as string}
            onChange={(v) => setBy(v as ScoreKey)}
            className={field}
            variant="bare"
            options={SCORES.map((s) => ({ value: s as string, label: s }))}
          />
        </div>
        <div>
          {label('Last N bars')}
          {num(barsN, setBarsN, 100)}
        </div>
        <div>
          {label('Min trades')}
          {num(minTrades, setMinTrades)}
        </div>
        {mode === 'sweep' ? (
          <div>
            {label('Train %')}
            {num(trainPct, (n) => setTrainPct(Math.min(95, Math.max(5, n))), 5)}
          </div>
        ) : (
          <>
            <div>
              {label('Train bars')}
              {num(trainBars, setTrainBars, 50)}
            </div>
            <div>
              {label('Test bars')}
              {num(testBars, setTestBars, 10)}
            </div>
          </>
        )}
        <div>
          {label('Random samples (0 = all)')}
          {num(samples, setSamples)}
        </div>
        <div>
          {label('Seed')}
          {num(seed, setSeed)}
        </div>
      </div>
      <div className="flex items-center gap-2">
        {running ? (
          <button type="button" className={smallBtn} onClick={() => jobRef.current?.cancel()}>
            Cancel
          </button>
        ) : (
          <button
            type="button"
            className="rounded-md bg-accent px-3 py-1 text-[11px] font-semibold text-on-accent hover:opacity-90"
            onClick={run}
          >
            Run optimizer
          </button>
        )}
        <span className="text-[11px] text-muted">
          {used} combination{used === 1 ? '' : 's'}
          {mode === 'walk' ? ' per window' : ''}
        </span>
      </div>
      {progress && (
        <div className="h-1.5 w-full overflow-hidden rounded-md bg-border">
          <div
            className="h-full bg-accent"
            style={{ width: Math.round((progress[0] / Math.max(1, progress[1])) * 100) + '%' }}
          />
        </div>
      )}
      {err && <p className="text-[11px] text-down">{err}</p>}
      {out && out.mode === 'sweep' && (
        <>
          <div className="text-[10px] text-muted">
            {out.combos} combinations in {out.ms} ms. Tuned on the train split; the holdout was
            scored once.
          </div>
          {out.best ? (
            <>
              <div className="flex items-center gap-2 text-[11px] text-fg">
                <span className="truncate">Best: {paramText(out.best.inputs)}</span>
                <button
                  type="button"
                  className={smallBtn + ' ml-auto'}
                  onClick={() => out.best && apply(out.best.inputs)}
                >
                  Apply
                </button>
              </div>
              <Stats title="Train" s={out.best.train} />
              <Stats title="Holdout (unseen)" s={out.best.holdout} />
            </>
          ) : (
            <p className="text-[11px] text-muted">No candidate reached the minimum trade count.</p>
          )}
          <div className="text-[10px] uppercase text-muted">Top by {by} (train)</div>
          {out.top.map((t, i) => (
            <div
              key={i}
              className="flex items-center gap-2 rounded-md px-1 py-1 text-[11px] hover:bg-border"
            >
              <span className="truncate text-fg">{paramText(t.inputs)}</span>
              <span
                className="ml-auto"
                style={{ color: t.metrics.netPnl >= 0 ? 'var(--color-up)' : 'var(--color-down)' }}
              >
                {fmt(t.metrics.netPnl)}
              </span>
              <button type="button" className={smallBtn} onClick={() => apply(t.inputs)}>
                Apply
              </button>
            </div>
          ))}
        </>
      )}
      {out && out.mode === 'walk' && out.oos && (
        <>
          <div className="text-[10px] text-muted">
            {out.windows?.length ?? 0} windows, {out.combos} combinations each, {out.ms} ms. Test
            periods were never tuned on.
          </div>
          <div className="rounded-md border border-border p-2 text-[11px]">
            <div className="mb-1 text-[10px] uppercase text-muted">Out-of-sample total</div>
            <div className="flex justify-between">
              <span className="text-muted">Net P&amp;L</span>
              <span
                style={{ color: out.oos.netPnl >= 0 ? 'var(--color-up)' : 'var(--color-down)' }}
              >
                {fmt(out.oos.netPnl)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Trades / win</span>
              <span className="text-fg">
                {out.oos.trades} / {out.oos.winRate.toFixed(0)}%
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Profitable windows</span>
              <span className="text-fg">
                {out.oos.profitableWindows} / {out.windows?.length ?? 0}
              </span>
            </div>
          </div>
          {(out.windows ?? []).map((w, i) => (
            <div
              key={i}
              className="flex items-center gap-2 rounded-md px-1 py-1 text-[11px] hover:bg-border"
            >
              <span className="truncate text-fg">{paramText(w.inputs)}</span>
              <span
                className="ml-auto"
                style={{ color: w.test.netPnl >= 0 ? 'var(--color-up)' : 'var(--color-down)' }}
              >
                {fmt(w.test.netPnl)}
              </span>
              <button type="button" className={smallBtn} onClick={() => apply(w.inputs)}>
                Apply
              </button>
            </div>
          ))}
        </>
      )}
    </div>
  )
}
