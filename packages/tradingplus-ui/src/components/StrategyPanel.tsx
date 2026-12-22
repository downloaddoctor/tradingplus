import { useMemo, useState } from 'react'
import type { TradeUi } from '../state/store'
import type { Bar } from '@tradingplus/chart-engine'
import { OptimizerPanel } from './OptimizerPanel'
import { buildReport } from '../script/strategyStats'
import type { ReportMeta } from '../script/strategyStats'
import { f2, fp, fs } from '../trading/format'
import { EquityDrawdown, PnlHistogram } from './strategyCharts'
import {
  Card,
  Chip,
  GREEN,
  Kpi,
  Kv,
  RED,
  Segmented,
  StatTable,
  TEXT,
  fi,
  fmtTime,
  fq,
  fx,
  tfLabel
} from './strategyParts'
import type { RowDef } from './strategyParts'

export type { ReportMeta }

type Tab = 'overview' | 'performance' | 'trades' | 'settings'
const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'performance', label: 'Performance' },
  { id: 'trades', label: 'Trades' },
  { id: 'settings', label: 'Settings' }
]

type SideFilter = 'all' | 'long' | 'short'
type TradeSort = 'time' | 'best' | 'worst'
const PAGE = 200

/** Right-hand strategy report: a result header, then tabs Overview (KPIs, equity with drawdown, long and short, P&L distribution), Performance, Trades and Settings (properties and optimizer). */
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
  const [tab, setTab] = useState<Tab>('overview')
  const [pctMode, setPctMode] = useState(false)
  const [sideFilter, setSideFilter] = useState<SideFilter>('all')
  const [sort, setSort] = useState<TradeSort>('time')
  const [limit, setLimit] = useState(PAGE)

  const capital = useMemo(() => {
    const d = meta.inputs.find((i) => i.group === 'Strategy' && /initial capital/i.test(i.name))
    const v = d ? Number(d.value) : NaN
    return Number.isFinite(v) && v > 0 ? v : 10000
  }, [meta])

  const r = useMemo(() => buildReport(trades, bars, capital), [trades, capital, bars])

  const barTimeOf = (i: number): number | undefined => bars[i]?.time

  const scale = pctMode ? 100 / capital : 1
  const eqVals = r.equity.map((v) => v * scale)
  const holdVals = r.hold.map((v) => v * scale)
  const ddVals = r.dd.map((v) => v * scale)
  const pnlMax = Math.max(1e-9, ...r.sorted.map((t) => Math.abs(t.pnl)))
  const netColor = r.all.net >= 0 ? GREEN : RED
  const winPct = Number.isFinite(r.all.winRate) ? r.all.winRate : 0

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

  const empty = (
    <div className="rounded-xl border border-dashed border-border px-3 py-8 text-center text-xs text-muted">
      <div className="mb-1 text-sm text-fg">No trades yet</div>
      Add a strategy script to the chart (it must call strategy.entry and strategy.close or
      strategy.exit). Capital, order size, commission and slippage are in the indicator's settings
      (gear icon in the legend, group Strategy).
    </div>
  )

  const shownTrades = useMemo(() => {
    const list = r.sorted
      .map((t, i) => ({ t, i }))
      .filter(({ t }) => sideFilter === 'all' || (sideFilter === 'long' ? t.dir > 0 : t.dir < 0))
    if (sort === 'best') list.sort((a, b) => b.t.pnl - a.t.pnl)
    else if (sort === 'worst') list.sort((a, b) => a.t.pnl - b.t.pnl)
    return list
  }, [r, sideFilter, sort])

  return (
    <aside className="max-md:fixed max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:z-[var(--z-phone-panel)] max-md:h-[calc(55dvh+env(safe-area-inset-bottom))] max-md:pb-[env(safe-area-inset-bottom)] max-md:w-full max-md:border-s-0 max-md:border-t flex w-96 shrink-0 flex-col border-s border-border bg-bg">
      <header className="border-b border-border px-3 pb-3.5 pt-3">
        <div className="truncate text-xs font-semibold text-strong">{meta.title}</div>
        <div className="mt-1 flex flex-wrap gap-1">
          <Chip>{meta.symbol}</Chip>
          <Chip>{tfLabel(meta.timeframe)}</Chip>
          <Chip>{bars.length} bars</Chip>
        </div>
        {has && (
          <div className="mt-2.5">
            <div className="flex items-baseline gap-2">
              <span
                className="text-2xl font-semibold leading-none tabular-nums"
                style={{ color: netColor }}
              >
                {fs(r.all.net)}
              </span>
              <span
                className="rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums"
                style={{
                  color: netColor,
                  background: 'color-mix(in srgb, ' + netColor + ' 16%, transparent)'
                }}
              >
                {fp((r.all.net / capital) * 100)}
              </span>
            </div>
            <div className="mt-1 text-[10px] text-muted">
              {r.all.n} trades · {fp(r.all.winRate)} win · PF {fx(r.all.pf)} ·{' '}
              {fmtTime(bars[0]?.time)} — {fmtTime(bars[bars.length - 1]?.time)}
            </div>
          </div>
        )}
        <nav
          className="mt-3 flex gap-0.5 rounded-lg bg-raised p-1"
          role="tablist"
          aria-label="Strategy report sections"
        >
          {TABS.map((x) => (
            <button
              key={x.id}
              type="button"
              role="tab"
              aria-selected={tab === x.id}
              onClick={() => setTab(x.id)}
              className={
                'flex-1 rounded-md px-1 py-1.5 text-[11px] transition-colors ' +
                (tab === x.id
                  ? 'bg-bg font-semibold text-strong shadow-sm'
                  : 'text-muted hover:text-fg')
              }
            >
              {x.label}
              {x.id === 'trades' && has ? ' ' + r.all.n : ''}
            </button>
          ))}
        </nav>
      </header>

      <div className="scroll-area flex-1 overflow-auto p-3">
        {tab === 'overview' && (
          <>
            {!has && empty}
            {has && (
              <>
                <div className="mb-3 grid grid-cols-3 gap-2">
                  <Kpi
                    label="Max drawdown"
                    value={'-' + f2(r.maxDd)}
                    sub={f2(r.maxDdPct) + '%'}
                    color={r.maxDd > 0 ? RED : TEXT}
                  />
                  <Kpi label="Profit factor" value={fx(r.all.pf)} />
                  <Kpi
                    label="Win rate"
                    value={fp(r.all.winRate)}
                    sub={r.all.wins + ' / ' + r.all.n}
                  />
                  <Kpi label="Sharpe" value={fx(r.sharpe)} sub="per trade" />
                  <Kpi
                    label="Avg trade"
                    value={fs(r.all.avg)}
                    color={r.all.avg >= 0 ? GREEN : RED}
                  />
                  <Kpi label="Avg bars held" value={fx(r.all.avgBars)} />
                </div>

                <Card
                  title="Equity and drawdown"
                  right={
                    <Segmented
                      options={[
                        { id: 'abs', label: 'Regular' },
                        { id: 'pct', label: 'Percent' }
                      ]}
                      value={pctMode ? 'pct' : 'abs'}
                      onChange={(v) => setPctMode(v === 'pct')}
                    />
                  }
                >
                  <EquityDrawdown eq={eqVals} hold={holdVals} dd={ddVals} pct={pctMode} />
                </Card>

                <Card title="Long vs short">
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        ['Long', r.long],
                        ['Short', r.short]
                      ] as const
                    ).map(([name, s]) => (
                      <div key={name} className="rounded-lg bg-bg px-2.5 py-2">
                        <div className="text-[10px] uppercase tracking-wider text-muted">
                          {name}
                        </div>
                        <div
                          className="text-sm font-semibold tabular-nums"
                          style={{ color: s.n ? (s.net >= 0 ? GREEN : RED) : TEXT }}
                        >
                          {s.n ? fs(s.net) : '—'}
                        </div>
                        <div className="text-[10px] text-muted">
                          {s.n} trades{s.n ? ' · ' + fp(s.winRate) : ''}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-border">
                    <div style={{ width: winPct + '%', background: GREEN }} />
                    <div style={{ width: 100 - winPct + '%', background: RED }} />
                  </div>
                  <div className="mt-1.5 flex justify-between text-[10px] text-muted">
                    <span style={{ color: GREEN }}>
                      {r.all.wins} wins · avg {fs(r.all.avgWin)}
                    </span>
                    <span style={{ color: RED }}>
                      {r.all.losses} losses · avg {fs(r.all.avgLoss)}
                    </span>
                  </div>
                </Card>

                <Card title="P&L distribution">
                  <PnlHistogram buckets={r.buckets} />
                </Card>
              </>
            )}
          </>
        )}

        {tab === 'performance' && (
          <>
            {!has && empty}
            {has && (
              <>
                <Card title="Performance">
                  <StatTable rows={perf} all={r.all} long={r.long} short={r.short} />
                </Card>
                <Card title="Trades analysis">
                  <StatTable rows={analysis} all={r.all} long={r.long} short={r.short} />
                </Card>
                <Card title="Risk-adjusted">
                  <Kv k="Sharpe ratio (per trade)" v={fx(r.sharpe)} />
                  <Kv k="Sortino ratio (per trade)" v={fx(r.sortino)} />
                  <Kv k="Max drawdown" v={'-' + f2(r.maxDd)} color={RED} />
                  <Kv k="Max drawdown %" v={f2(r.maxDdPct) + '%'} color={RED} />
                  <Kv
                    k="Net profit / max drawdown"
                    v={r.maxDd > 0 ? f2(r.all.net / r.maxDd) : '—'}
                  />
                  <Kv
                    k="Expectancy (avg P&L)"
                    v={fs(r.all.avg)}
                    color={r.all.avg >= 0 ? GREEN : RED}
                  />
                  <Kv k="Return on initial capital" v={fp((r.all.net / capital) * 100)} />
                </Card>
              </>
            )}
          </>
        )}

        {tab === 'trades' && (
          <>
            {!has && empty}
            {has && (
              <>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <Segmented
                    options={[
                      { id: 'all', label: 'All' },
                      { id: 'long', label: 'Long' },
                      { id: 'short', label: 'Short' }
                    ]}
                    value={sideFilter}
                    onChange={(v) => {
                      setSideFilter(v)
                      setLimit(PAGE)
                    }}
                  />
                  <Segmented
                    options={[
                      { id: 'time', label: 'Latest' },
                      { id: 'best', label: 'Best' },
                      { id: 'worst', label: 'Worst' }
                    ]}
                    value={sort}
                    onChange={(v) => {
                      setSort(v)
                      setLimit(PAGE)
                    }}
                  />
                </div>
                <div className="mb-1.5 text-[10px] text-muted">{shownTrades.length} trades</div>
                <div className="flex flex-col gap-1.5">
                  {shownTrades.slice(0, limit).map(({ t, i }) => {
                    const c = t.pnl >= 0 ? GREEN : RED
                    const sideColor = t.dir > 0 ? GREEN : RED
                    return (
                      <div
                        key={i}
                        role="button"
                        tabIndex={0}
                        title="Click to jump to this trade"
                        onClick={() => onFocusTrade(t)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') onFocusTrade(t)
                        }}
                        className="flex cursor-pointer overflow-hidden rounded-lg border border-border bg-raised/30 text-[11px] transition-colors hover:bg-hover2"
                      >
                        <span className="w-1 shrink-0" style={{ background: c }} />
                        <div className="min-w-0 flex-1 px-2.5 py-2">
                          <div className="flex items-center gap-2">
                            <span className="text-muted">#{i + 1}</span>
                            <span
                              className="rounded px-1.5 py-px text-[10px] font-semibold"
                              style={{
                                color: sideColor,
                                background: 'color-mix(in srgb, ' + sideColor + ' 18%, transparent)'
                              }}
                            >
                              {t.dir > 0 ? 'LONG' : 'SHORT'}
                            </span>
                            <span className="truncate text-fg">{t.id}</span>
                            <span
                              className="ms-auto font-semibold tabular-nums"
                              style={{ color: c }}
                            >
                              {fs(t.pnl)}
                            </span>
                          </div>
                          <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-border">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: (Math.abs(t.pnl) / pnlMax) * 100 + '%',
                                background: c
                              }}
                            />
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-muted">
                            <span>
                              {fmtTime(barTimeOf(t.entryBar))} → {fmtTime(barTimeOf(t.exitBar))}
                            </span>
                            <span>
                              {f2(t.entryPrice)} → {f2(t.exitPrice)}
                            </span>
                            <span>Qty {fq(t.qty)}</span>
                            <span style={{ color: c }}>
                              {fp((t.pnl / Math.max(1e-9, Math.abs(t.entryPrice * t.qty))) * 100)}
                            </span>
                            {(t.fee ?? 0) > 0 && <span>Fee {f2(t.fee ?? 0)}</span>}
                            <button
                              type="button"
                              title="Replay this trade from just before entry (paused)"
                              onClick={(e) => {
                                e.stopPropagation()
                                onReplayTrade(t)
                              }}
                              className="ms-auto rounded-md border border-border px-2 py-0.5 text-[10px] text-fg hover:bg-accent"
                            >
                              Replay
                            </button>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
                {shownTrades.length > limit && (
                  <button
                    type="button"
                    onClick={() => setLimit((n) => n + PAGE)}
                    className="mt-2 w-full rounded-lg border border-border py-1.5 text-[11px] text-fg hover:bg-hover2"
                  >
                    Show {Math.min(PAGE, shownTrades.length - limit)} more
                  </button>
                )}
              </>
            )}
          </>
        )}

        {tab === 'settings' && (
          <>
            <Card title="Properties">
              <Kv
                k="Trading range"
                v={fmtTime(bars[0]?.time) + ' — ' + fmtTime(bars[bars.length - 1]?.time)}
              />
              <Kv k="Symbol" v={meta.symbol} />
              <Kv k="Timeframe" v={tfLabel(meta.timeframe)} />
              <Kv k="Bars loaded" v={bars.length} />
              <Kv k="Initial capital" v={f2(capital)} />
            </Card>
            {stratProps.length > 0 && (
              <Card title="Strategy settings">
                {stratProps.map((i) => (
                  <Kv key={i.name} k={i.name} v={showVal(i)} />
                ))}
              </Card>
            )}
            {stratInputs.length > 0 && (
              <Card title="Inputs">
                {stratInputs.map((i) => (
                  <Kv key={i.name} k={i.name} v={showVal(i)} />
                ))}
              </Card>
            )}
            <Card title="Optimizer">
              <OptimizerPanel bars={bars} />
            </Card>
          </>
        )}
      </div>
    </aside>
  )
}
