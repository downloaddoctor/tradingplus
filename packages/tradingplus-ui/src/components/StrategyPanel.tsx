import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import type { TradeUi } from '../state/store'
import type { Bar } from '@tradingplus/chart-engine'
import { OptimizerPanel } from './OptimizerPanel'
import { pnlColor } from './uniform'
import { sideStats } from '../script/strategyStats'
import type { ReportMeta, Side } from '../script/strategyStats'

export type { ReportMeta }

const GREEN = pnlColor(1)
const RED = pnlColor(-1)
const MUTED = 'var(--color-muted)'
const TEXT = 'var(--color-fg)'

import { f2, fmtStamp, fp, fs } from '../trading/format'
const fi = (n: number) => (Number.isFinite(n) ? String(Math.round(n)) : '—')
const fq = (n: number) => String(Math.round(n * 100) / 100)

function fmtTime(sec: number | undefined): string {
  if (sec === undefined || !Number.isFinite(sec)) return '—'
  return fmtStamp(sec)
}

function tfLabel(tf: number): string {
  if (tf % 86400 === 0) return tf / 86400 + ' day' + (tf / 86400 > 1 ? 's' : '')
  if (tf % 3600 === 0) return tf / 3600 + ' hour' + (tf / 3600 > 1 ? 's' : '')
  if (tf % 60 === 0) return tf / 60 + ' minute' + (tf / 60 > 1 ? 's' : '')
  return tf + ' s'
}

interface RowDef {
  label: string
  get: (s: Side) => number
  fmt: (n: number) => string
  signed?: boolean
  allOnly?: boolean
}

function StatTable({
  rows,
  all,
  long,
  short
}: {
  rows: RowDef[]
  all: Side
  long: Side
  short: Side
}) {
  const cell = (r: RowDef, s: Side, dim?: boolean) => {
    const v = r.get(s)
    const color =
      r.signed && Number.isFinite(v) && v !== 0 ? (v > 0 ? GREEN : RED) : dim ? MUTED : TEXT
    return (
      <span className="text-end" style={{ color }}>
        {v === Infinity ? '∞' : Number.isFinite(v) ? r.fmt(v) : '—'}
      </span>
    )
  }
  return (
    <div className="text-[11px]">
      <div className="grid grid-cols-[1.6fr_1fr_1fr_1fr] gap-x-2 border-b border-border pb-1 text-[10px] uppercase text-muted">
        <span />
        <span className="text-end">All</span>
        <span className="text-end">Long</span>
        <span className="text-end">Short</span>
      </div>
      {rows.map((r) => (
        <div
          key={r.label}
          className="grid grid-cols-[1.6fr_1fr_1fr_1fr] gap-x-2 border-b border-line2 py-1"
        >
          <span className="text-muted">{r.label}</span>
          {cell(r, all)}
          {r.allOnly ? <span /> : cell(r, long, true)}
          {r.allOnly ? <span /> : cell(r, short, true)}
        </div>
      ))}
    </div>
  )
}

function Kv({ k, v, color }: { k: string; v: ReactNode; color?: string }) {
  return (
    <div className="flex justify-between gap-3 py-0.5 text-[11px]">
      <span className="shrink-0 text-muted">{k}</span>
      <span className="text-end" style={{ color: color ?? TEXT }}>
        {v}
      </span>
    </div>
  )
}

function Section({
  title,
  children,
  defaultOpen = true
}: {
  title: string
  children: ReactNode
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="mb-3 rounded-md border border-border p-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-1.5 text-start text-[10px] font-semibold uppercase tracking-wide text-muted hover:text-fg"
      >
        <span className="inline-block w-2 text-[9px]">{open ? '▼' : '▶'}</span>
        {title}
      </button>
      {open && <div className="mt-1">{children}</div>}
    </div>
  )
}

const CW = 400
const CH = 130
const BH = 50

function linePath(vals: number[], lo: number, hi: number): string {
  const span = hi - lo || 1
  return vals
    .map((v, i) => {
      const x = vals.length > 1 ? (i / (vals.length - 1)) * CW : 0
      const y = CH - ((v - lo) / span) * CH
      return (i === 0 ? 'M' : 'L') + x.toFixed(1) + ',' + y.toFixed(1)
    })
    .join('')
}

/** Right-hand strategy report: one scrollable page (summary, equity, performance, analysis, risk, properties, trades, optimizer). */
export function StrategyPanel({
  bars,
  trades,
  meta,
  onFocusTrade,
  onReplayTrade
}: {
  bars: Bar[]
  trades: TradeUi[]
  meta: ReportMeta
  onFocusTrade: (t: TradeUi) => void
  onReplayTrade: (t: TradeUi) => void
}) {
  const [pctMode, setPctMode] = useState(false)

  const capital = useMemo(() => {
    const d = meta.inputs.find((i) => i.group === 'Strategy' && /initial capital/i.test(i.name))
    const v = d ? Number(d.value) : NaN
    return Number.isFinite(v) && v > 0 ? v : 10000
  }, [meta])

  const r = useMemo(() => {
    const sorted = [...trades].sort((a, b) => a.exitBar - b.exitBar)
    const all = sideStats(sorted)
    const long = sideStats(sorted.filter((t) => t.dir > 0))
    const short = sideStats(sorted.filter((t) => t.dir < 0))
    let eq = 0
    let peak = 0
    let maxDd = 0
    let maxDdPct = 0
    const equity: number[] = [0]
    const dd: number[] = [0]
    for (const t of sorted) {
      eq += t.pnl
      peak = Math.max(peak, eq)
      const d = peak - eq
      maxDd = Math.max(maxDd, d)
      maxDdPct = Math.max(maxDdPct, (d / (capital + peak)) * 100)
      equity.push(eq)
      dd.push(-d)
    }
    const n = sorted.length
    const rets = sorted.map((t) => t.pnl / Math.max(1e-9, Math.abs(t.entryPrice * t.qty)))
    const mean = n ? rets.reduce((a, x) => a + x, 0) / n : 0
    const sd = n > 1 ? Math.sqrt(rets.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1)) : 0
    const dsd = n > 1 ? Math.sqrt(rets.reduce((a, x) => a + Math.min(0, x) ** 2, 0) / n) : 0
    // Buy & hold: invest the initial capital at the first entry price, hold to the last bar.
    let buyHold = NaN
    if (n > 0 && bars.length > 0) {
      const first = sorted.reduce((a, t) => (t.entryBar < a.entryBar ? t : a), sorted[0])
      if (first.entryPrice > 0) {
        buyHold = ((bars[bars.length - 1].close - first.entryPrice) / first.entryPrice) * capital
      }
    }
    return {
      sorted,
      all,
      long,
      short,
      equity,
      dd,
      maxDd,
      maxDdPct,
      sharpe: sd > 0 ? mean / sd : NaN,
      sortino: dsd > 0 ? mean / dsd : NaN,
      buyHold
    }
  }, [trades, capital, bars])

  const barTimeOf = (i: number): number | undefined => bars[i]?.time

  const scale = pctMode ? 100 / capital : 1
  const eqVals = r.equity.map((v) => v * scale)
  const lo = Math.min(...eqVals, 0)
  const hi = Math.max(...eqVals, 0)
  const zeroY = CH - ((0 - lo) / (hi - lo || 1)) * CH
  const eqLine = linePath(eqVals, lo, hi)
  const eqArea = eqLine ? `${eqLine}L${CW},${zeroY.toFixed(1)}L0,${zeroY.toFixed(1)}Z` : ''
  const pnlMax = Math.max(1e-9, ...r.sorted.map((t) => Math.abs(t.pnl)))
  const last = eqVals[eqVals.length - 1] ?? 0
  const up = last >= 0

  const perf: RowDef[] = [
    { label: 'Net profit', get: (s) => s.net, fmt: fs, signed: true },
    { label: 'Net profit %', get: (s) => (s.net / capital) * 100, fmt: fp, signed: true },
    { label: 'Gross profit', get: (s) => s.gw, fmt: f2 },
    { label: 'Gross loss', get: (s) => -s.gl, fmt: f2 },
    { label: 'Profit factor', get: (s) => s.pf, fmt: f2 },
    { label: 'Commission paid', get: (s) => s.fees, fmt: f2 },
    { label: 'Buy & hold return', get: () => r.buyHold, fmt: fs, signed: true, allOnly: true }
  ]
  const analysis: RowDef[] = [
    { label: 'Total trades', get: (s) => s.n, fmt: fi },
    { label: 'Winning trades', get: (s) => s.wins, fmt: fi },
    { label: 'Losing trades', get: (s) => s.losses, fmt: fi },
    { label: 'Percent profitable', get: (s) => s.winRate, fmt: fp },
    { label: 'Avg P&L', get: (s) => s.avg, fmt: fs, signed: true },
    { label: 'Avg winning trade', get: (s) => s.avgWin, fmt: fs, signed: true },
    { label: 'Avg losing trade', get: (s) => s.avgLoss, fmt: fs, signed: true },
    { label: 'Ratio avg win / avg loss', get: (s) => s.ratio, fmt: f2 },
    { label: 'Largest winning trade', get: (s) => s.largestWin, fmt: fs, signed: true },
    { label: 'Largest losing trade', get: (s) => s.largestLoss, fmt: fs, signed: true },
    { label: 'Avg bars in trades', get: (s) => s.avgBars, fmt: f2 },
    { label: 'Avg bars in winners', get: (s) => s.avgBarsWin, fmt: f2 },
    { label: 'Avg bars in losers', get: (s) => s.avgBarsLoss, fmt: f2 },
    { label: 'Max consecutive wins', get: (s) => s.maxConsWins, fmt: fi },
    { label: 'Max consecutive losses', get: (s) => s.maxConsLosses, fmt: fi }
  ]

  const has = r.all.n > 0
  const stratInputs = meta.inputs.filter((i) => i.group !== 'Strategy')
  const stratProps = meta.inputs.filter((i) => i.group === 'Strategy')
  const showVal = (i: ReportMeta['inputs'][number]) =>
    i.kind === 'bool' ? (i.value === '1' || i.value === 'true' ? 'On' : 'Off') : i.value

  return (
    <aside className="max-md:fixed max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:z-[var(--z-phone-panel)] max-md:h-[calc(55dvh+env(safe-area-inset-bottom))] max-md:pb-[env(safe-area-inset-bottom)] max-md:w-full max-md:border-s-0 max-md:border-t flex w-96 shrink-0 flex-col border-s border-border bg-bg">
      <div className="truncate border-b border-border px-3 py-2 text-xs font-semibold text-fg">
        <span className="max-md:hidden">Strategy report · </span>
        {meta.title}
      </div>
      <div className="scroll-area flex-1 overflow-auto p-2">
        {!has && (
          <p className="px-1 py-3 text-xs text-muted">
            No trades yet. Add a strategy script to the chart (it must call strategy.entry and
            strategy.close or strategy.exit). Capital, order size, commission and slippage are in
            the indicator's settings (gear icon in the legend, group Strategy).
          </p>
        )}

        {has && (
          <>
            <div className="mb-3 grid grid-cols-2 gap-2">
              <div className="rounded-md border border-border p-2">
                <div className="text-[10px] uppercase text-muted">Total P&amp;L</div>
                <div
                  className="text-base font-semibold"
                  style={{ color: r.all.net >= 0 ? GREEN : RED }}
                >
                  {fs(r.all.net)}{' '}
                  <span className="text-[11px]">{fs((r.all.net / capital) * 100)}%</span>
                </div>
              </div>
              <div className="rounded-md border border-border p-2">
                <div className="text-[10px] uppercase text-muted">Max drawdown</div>
                <div className="text-base font-semibold text-fg">
                  {f2(r.maxDd)} <span className="text-[11px]">{f2(r.maxDdPct)}%</span>
                </div>
              </div>
              <div className="rounded-md border border-border p-2">
                <div className="text-[10px] uppercase text-muted">Profitable trades</div>
                <div className="text-base font-semibold text-fg">
                  {fp(r.all.winRate)}{' '}
                  <span className="text-[11px]">
                    {r.all.wins}/{r.all.n}
                  </span>
                </div>
              </div>
              <div className="rounded-md border border-border p-2">
                <div className="text-[10px] uppercase text-muted">Profit factor</div>
                <div className="text-base font-semibold text-fg">
                  {r.all.pf === Infinity ? '∞' : f2(r.all.pf)}
                </div>
              </div>
            </div>

            <Section title="Equity chart">
              <div className="mb-1 flex items-center justify-between">
                <span className="text-[10px] uppercase text-muted">Cumulative P&amp;L</span>
                <div className="flex overflow-hidden rounded-md border border-border text-[10px]">
                  {[false, true].map((m) => (
                    <button
                      key={String(m)}
                      type="button"
                      onClick={() => setPctMode(m)}
                      className={
                        'px-2 py-0.5 ' +
                        (pctMode === m ? 'bg-fg text-bg' : 'text-muted hover:text-strong')
                      }
                    >
                      {m ? 'Percent' : 'Regular'}
                    </button>
                  ))}
                </div>
              </div>
              <div className="relative">
                <svg
                  className="h-36 w-full rounded-md border border-border"
                  viewBox={`0 0 ${CW} ${CH}`}
                  preserveAspectRatio="none"
                  aria-label="Cumulative P&L"
                >
                  <line
                    x1="0"
                    x2={CW}
                    y1={zeroY}
                    y2={zeroY}
                    stroke="var(--color-border2)"
                    strokeDasharray="4 4"
                    vectorEffect="non-scaling-stroke"
                  />
                  <path d={eqArea} fill={up ? GREEN : RED} fillOpacity="0.12" />
                  <path
                    d={eqLine}
                    fill="none"
                    stroke={up ? GREEN : RED}
                    strokeWidth="1.5"
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>
                <span className="absolute left-1 top-0.5 text-[9px] text-muted">
                  {f2(hi)}
                  {pctMode ? '%' : ''}
                </span>
                <span className="absolute bottom-0.5 left-1 text-[9px] text-muted">
                  {f2(lo)}
                  {pctMode ? '%' : ''}
                </span>
                <span
                  className="absolute end-1 top-0.5 rounded-md px-1 text-[10px] font-semibold text-strong"
                  style={{ background: up ? GREEN : RED }}
                >
                  {f2(last)}
                  {pctMode ? '%' : ''}
                </span>
              </div>
              <div className="mt-2 text-[10px] uppercase text-muted">P&amp;L per trade</div>
              <svg
                className="h-14 w-full rounded-md border border-border"
                viewBox={`0 0 ${CW} ${BH}`}
                preserveAspectRatio="none"
                aria-label="P&L per trade"
              >
                <line
                  x1="0"
                  x2={CW}
                  y1={BH / 2}
                  y2={BH / 2}
                  stroke="var(--color-border2)"
                  vectorEffect="non-scaling-stroke"
                />
                {r.sorted.map((t, i) => {
                  const w = CW / r.sorted.length
                  const h = (Math.abs(t.pnl) / pnlMax) * (BH / 2 - 1)
                  return (
                    <rect
                      key={i}
                      x={i * w + w * 0.1}
                      width={Math.max(0.5, w * 0.8)}
                      y={t.pnl >= 0 ? BH / 2 - h : BH / 2}
                      height={Math.max(0.5, h)}
                      fill={t.pnl >= 0 ? GREEN : RED}
                    />
                  )
                })}
              </svg>
              <div className="mt-2 text-[10px] uppercase text-muted">Drawdown</div>
              <svg
                className="h-12 w-full rounded-md border border-border"
                viewBox={`0 0 ${CW} ${CH}`}
                preserveAspectRatio="none"
                aria-label="Drawdown"
              >
                <path
                  d={linePath(r.dd, Math.min(...r.dd, 0), 0)}
                  fill="none"
                  stroke={RED}
                  strokeWidth="1.5"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
            </Section>

            <Section title="Performance">
              <StatTable rows={perf} all={r.all} long={r.long} short={r.short} />
            </Section>

            <Section title="Trades analysis">
              <StatTable rows={analysis} all={r.all} long={r.long} short={r.short} />
            </Section>

            <Section title="Risk-adjusted performance">
              <Kv k="Sharpe ratio (per trade)" v={f2(r.sharpe)} />
              <Kv k="Sortino ratio (per trade)" v={f2(r.sortino)} />
              <Kv k="Max drawdown" v={'-' + f2(r.maxDd)} color={RED} />
              <Kv k="Max drawdown %" v={f2(r.maxDdPct) + '%'} color={RED} />
              <Kv k="Net profit / max drawdown" v={r.maxDd > 0 ? f2(r.all.net / r.maxDd) : '—'} />
              <Kv k="Expectancy (avg P&L)" v={fs(r.all.avg)} color={r.all.avg >= 0 ? GREEN : RED} />
              <Kv k="Return on initial capital" v={fp((r.all.net / capital) * 100)} />
            </Section>
          </>
        )}

        <Section title="Properties">
          <Kv
            k="Trading range"
            v={fmtTime(bars[0]?.time) + ' — ' + fmtTime(bars[bars.length - 1]?.time)}
          />
          <Kv k="Symbol" v={meta.symbol} />
          <Kv k="Timeframe" v={tfLabel(meta.timeframe)} />
          <Kv k="Bars loaded" v={bars.length} />
          {stratProps.length > 0 && (
            <div className="mt-1 border-t border-line2 pt-1">
              {stratProps.map((i) => (
                <Kv key={i.name} k={i.name} v={showVal(i)} />
              ))}
            </div>
          )}
          {stratInputs.length > 0 && (
            <div className="mt-1 border-t border-line2 pt-1">
              {stratInputs.map((i) => (
                <Kv key={i.name} k={i.name} v={showVal(i)} />
              ))}
            </div>
          )}
        </Section>

        {has && (
          <Section title={'Trades (' + r.all.n + ')'}>
            <div className="flex flex-col">
              {r.sorted.map((t, i) => (
                <div
                  key={i}
                  title="Click to jump to this trade"
                  onClick={() => onFocusTrade(t)}
                  className="cursor-pointer border-b border-line2 px-1 py-1.5 text-[11px] hover:bg-hover2"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-muted">#{i + 1}</span>
                    <span style={{ color: t.dir > 0 ? GREEN : RED }}>
                      {t.dir > 0 ? 'Long' : 'Short'}
                    </span>
                    <span className="truncate text-fg">{t.id}</span>
                    <span
                      className="ms-auto font-semibold"
                      style={{ color: t.pnl >= 0 ? GREEN : RED }}
                    >
                      {fs(t.pnl)}
                    </span>
                    <button
                      type="button"
                      title="Replay this trade from just before entry (paused)"
                      onClick={(e) => {
                        e.stopPropagation()
                        onReplayTrade(t)
                      }}
                      className="rounded-md border border-border px-1.5 text-[10px] text-fg hover:bg-accent"
                    >
                      Replay
                    </button>
                  </div>
                  <div className="mt-0.5 flex flex-wrap gap-x-3 text-[10px] text-muted">
                    <span>
                      {fmtTime(barTimeOf(t.entryBar))} → {fmtTime(barTimeOf(t.exitBar))}
                    </span>
                    <span>
                      {f2(t.entryPrice)} → {f2(t.exitPrice)}
                    </span>
                    <span>Qty {fq(t.qty)}</span>
                    <span>
                      {fp((t.pnl / Math.max(1e-9, Math.abs(t.entryPrice * t.qty))) * 100)}
                    </span>
                    {(t.fee ?? 0) > 0 && <span>Fee {f2(t.fee ?? 0)}</span>}
                  </div>
                </div>
              ))}
            </div>
          </Section>
        )}

        <Section title="Optimizer" defaultOpen={false}>
          <OptimizerPanel bars={bars} />
        </Section>
      </div>
    </aside>
  )
}
