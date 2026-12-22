import { memo, useState } from 'react'
import type { ComponentProps } from 'react'
import type { Bar, OverlaySpec } from '@tradingplus/chart-engine'
import { formatPrice } from '@tradingplus/chart-engine'
import { useCrosshairBarTime } from '../chart/crosshairStore'
import { INDICATOR_LABELS, useStore } from '../state/store'
import type { IndicatorConfig } from '../state/store'
import { Icon } from './Icon'
import { Tooltip } from './Tooltip'
import { SHARED_BUFFERS } from '../bars/barColumns'
import { toggleWatch, useIsWatched } from '../workspace/watchlistStore'
import { count, fixed, volumeText } from '../trading/format'
import { LegendRow as LegendRowRaw, btn } from './LegendRow'
import { profNote, withProf } from '../dev/prof'
import { ConsoleScriptRow, ScriptIndRow as ScriptIndRowRaw } from './ScriptLegendRows'

type LegendRowProps = ComponentProps<typeof LegendRowRaw>

function sameLegendValues(a: LegendRowProps['values'], b: LegendRowProps['values']): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i].v !== b[i].v || a[i].c !== b[i].c) return false
  return true
}

// Rows of built-in indicators: their callbacks only use the indicator id (the row key) and the hidden flag (a prop),
// so a row re-renders only when its own title, visibility or crosshair values change.
const LegendRow = withProf(
  'LegendRow',
  memo(
    LegendRowRaw,
    (p: LegendRowProps, n: LegendRowProps) =>
      p.title === n.title && p.hidden === n.hidden && sameLegendValues(p.values, n.values)
  )
)
const ScriptIndRow = withProf('ScriptIndRow', ScriptIndRowRaw)

interface ChartLegendProps {
  bars: Bar[]

  symbol: string
  // instrument id of the chart symbol (favorite star); absent for imported datasets
  symbolId?: string
  timeframeLabel: string
  scriptTitle: string
  series: Array<{ title: string; color: string; values: ArrayLike<number>; colors?: string[] }>
  scriptOffset: number
  overlays: OverlaySpec[]
  kind?: string
  source?: string
  marketOpen?: boolean | null
  // label of the symbol being loaded; replaces the bar count meanwhile
  loading?: string
}

function findBar(bars: Bar[], t: number | null): { bar: Bar; prev?: Bar; index: number } | null {
  if (bars.length === 0) return null
  if (t === null) {
    return { bar: bars[bars.length - 1], prev: bars[bars.length - 2], index: bars.length - 1 }
  }
  let lo = 0
  let hi = bars.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (bars[mid].time <= t) lo = mid
    else hi = mid - 1
  }
  return { bar: bars[lo], prev: bars[lo - 1], index: lo }
}

const KIND_LABELS: Record<string, string> = {
  CRYPTOCURRENCY: 'CRYPTO',
  EQUITY: 'STOCK',
  ETF: 'ETF',
  CURRENCY: 'FOREX',
  FUTURE: 'FUTURES',
  INDEX: 'INDEX',
  MUTUALFUND: 'FUND'
}

// Module-level so React keeps the DOM between renders (a component defined inside ChartLegend remounted on every pan frame).
function Item({ k, v, color }: { k: string; v: number; color: string }) {
  return (
    <span className="flex gap-1 max-md:hidden">
      <span className="text-muted">{k}</span>
      <span style={{ color }}>{formatPrice(v)}</span>
    </span>
  )
}

function indicatorTitle(ind: IndicatorConfig): string {
  const p = ind.params
  const parts =
    ind.type === 'macd'
      ? [p.fast, p.slow, p.signal]
      : ind.type === 'bollinger'
        ? [p.period, p.mult]
        : [p.period]
  return `${INDICATOR_LABELS[ind.type]} ${parts.filter((x) => x !== undefined).join(' ')}`.trim()
}

interface HeaderProps {
  symbol: string
  symbolId?: string
  timeframeLabel: string
  kind?: string
  source?: string
  marketOpen?: boolean | null
  loading?: string
  barCount: number
}

// Symbol line: depends only on these primitives, so pan/crosshair frames skip it entirely.
const LegendHeader = memo(function LegendHeader({
  symbol,
  symbolId,
  timeframeLabel,
  kind,
  source,
  marketOpen,
  loading,
  barCount
}: HeaderProps) {
  const watched = useIsWatched(symbolId ?? '')
  return (
    <div className="pointer-events-auto flex w-fit items-center gap-1.5 rounded-md px-1 text-[13px] font-semibold text-fg ring-1 ring-transparent hover:bg-bg hover:ring-border">
      <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-orange text-[9px] font-bold leading-none text-on-accent">
        {symbol.charAt(0)}
      </span>
      <span>{symbol}</span>
      {symbolId && (
        <Tooltip
          title={watched ? 'Remove from watchlist' : 'Add to watchlist'}
          text="Keep this symbol one click away in the watchlist."
        >
          <button
            type="button"
            className={btn}
            aria-label={watched ? 'Remove from watchlist' : 'Add to watchlist'}
            onClick={() => toggleWatch(symbolId)}
          >
            <Icon name="star" size={14} className={watched ? 'fill-current text-fg' : ''} />
          </button>
        </Tooltip>
      )}
      <span className="text-muted">·</span>
      <span>{timeframeLabel}</span>
      <span className="text-muted">·</span>
      {kind && <span>{KIND_LABELS[kind] ?? kind}</span>}
      {marketOpen !== null && marketOpen !== undefined && (
        <span
          className={
            'hidden items-center gap-1 rounded-full px-1.5 min-[720px]:flex text-[11px] font-medium leading-4 ' +
            (marketOpen ? 'bg-up/20 text-up' : 'bg-down/20 text-down')
          }
        >
          <span className={'h-1.5 w-1.5 rounded-full ' + (marketOpen ? 'bg-up' : 'bg-down')} />
          {marketOpen ? 'Open' : 'Closed'}
        </span>
      )}
      {source && (
        <span className="hidden items-center gap-1 rounded-full bg-border px-1.5 min-[720px]:flex text-[11px] font-medium leading-4 text-fg2">
          {source}
        </span>
      )}
      {SHARED_BUFFERS && (
        <Tooltip
          title="Zero-copy data"
          text="SharedArrayBuffer is active, so workers read chart data without copying it."
        >
          <span
            aria-label="SharedArrayBuffer in use"
            role="img"
            className="flex shrink-0 items-center text-muted"
          >
            <Icon name="cpu" size={14} />
          </span>
        </Tooltip>
      )}
      {loading ? (
        <span role="status" className="shrink-0 animate-pulse text-[11px] font-medium text-orange">
          {loading === symbol ? 'loading…' : `loading ${loading}…`}
        </span>
      ) : (
        <Tooltip title="Bars loaded" text="Candles currently held in memory for this chart.">
          <span className="shrink-0 text-[11px] font-medium text-muted">
            {count(barCount)} bars
          </span>
        </Tooltip>
      )}
    </div>
  )
})

// overlays are rebuilt on every pan frame (their clip window moves) but the legend reads one bar of them: same ids and colours = same legend; bars, series and the stores it subscribes to still re-render it
function sameLegend(p: ChartLegendProps, n: ChartLegendProps): boolean {
  if (p.overlays !== n.overlays) {
    if (p.overlays.length !== n.overlays.length) return false
    for (let i = 0; i < p.overlays.length; i++)
      if (p.overlays[i].id !== n.overlays[i].id || p.overlays[i].color !== n.overlays[i].color)
        return false
  }
  for (const k of Object.keys(n) as (keyof ChartLegendProps)[])
    if (k !== 'overlays' && p[k] !== n[k]) return false
  return true
}

export const ChartLegend = memo(function ChartLegend({
  bars,
  symbol,
  symbolId,
  timeframeLabel,
  scriptTitle,
  series,
  scriptOffset,
  kind,
  source,
  marketOpen,
  overlays,
  loading
}: ChartLegendProps) {
  const hoverTime = useCrosshairBarTime(bars)
  const hidden = useStore((s) => s.scriptHidden)
  const scriptOverlay = useStore((s) => s.scriptOverlay)
  const hasScript = useStore((s) => s.series.length > 0)
  const indicators = useStore((s) => s.indicators)
  const updateIndicator = useStore((s) => s.updateIndicator)
  const removeIndicator = useStore((s) => s.removeIndicator)
  const setIndicatorSettingsId = useStore((s) => s.setIndicatorSettingsId)
  const scriptIndicators = useStore((s) => s.scriptIndicators)
  const scriptIndResults = useStore((s) => s.scriptIndResults)
  const [collapsed, setCollapsed] = useState(false)
  profNote('legendOverlays', overlays.length)
  profNote('legendIndicators', indicators.length + scriptIndicators.length)
  const hit = findBar(bars, hoverTime)
  if (!hit) return null
  const { bar, prev, index } = hit
  const barTime = bar.time
  const ref = prev ? prev.close : bar.open
  const change = bar.close - ref
  const pct = ref ? (change / ref) * 100 : 0
  const color = change >= 0 ? 'var(--color-up)' : 'var(--color-down)'
  const sign = change >= 0 ? '+' : ''

  const si = index - scriptOffset
  const scriptValues = series
    .map((ps) => ({ v: ps.values[si], c: ps.colors?.[si] ?? ps.color }))
    .filter((x) => typeof x.v === 'number' && Number.isFinite(x.v))
    .slice(0, 10) as Array<{ v: number; c: string }>

  const indicatorValues = (ind: { id: string }): Array<{ v: number; c: string }> => {
    const out: Array<{ v: number; c: string }> = []
    for (const ov of overlays) {
      if (!ov.id || (ov.id !== ind.id && !ov.id.startsWith(ind.id + ':'))) continue
      let lo = 0
      let hi = ov.points.length - 1
      while (lo <= hi) {
        const mid = (lo + hi) >> 1
        const t = ov.points.time[mid]
        if (t === barTime) {
          out.push({ v: ov.points.value[mid], c: ov.color })
          break
        }
        if (t < barTime) lo = mid + 1
        else hi = mid - 1
      }
    }
    return out
  }

  // A visible script with its own sub pane shows its row there, not here (hidden ones stay here
  // so they can be shown again).
  const inPane = (id: string): boolean => {
    const r = scriptIndResults[id]
    return !!r && r.overlay === false && r.series.length > 0
  }
  const rowScripts = scriptIndicators.filter((s) => s.hidden || !inPane(s.id))
  const consoleInPane = !hidden && !scriptOverlay && series.length > 0
  const showConsole = hasScript && !consoleInPane

  return (
    <div className="pointer-events-none absolute left-2 top-1 z-[var(--z-hud)] flex flex-col gap-0.5 select-none">
      <div className="flex flex-col gap-0">
        <LegendHeader
          symbol={symbol}
          symbolId={symbolId}
          timeframeLabel={timeframeLabel}
          kind={kind}
          source={source}
          marketOpen={marketOpen}
          loading={loading}
          barCount={bars.length}
        />
        <div className="group pointer-events-auto relative flex w-fit max-w-[70vw] items-center">
          <div className="flex w-fit max-w-[70vw] flex-wrap items-center gap-x-2 gap-y-0 rounded-md px-1 font-mono text-[11px] leading-5 ring-1 ring-transparent group-hover:bg-bg group-hover:ring-border">
            <Item k="O" v={bar.open} color={color} />
            <Item k="H" v={bar.high} color={color} />
            <Item k="L" v={bar.low} color={color} />
            <Item k="C" v={bar.close} color={color} />
            {bar.volume !== undefined && (
              <span className="flex gap-1">
                <span className="text-muted">Vol</span>
                <span className="text-fg">{volumeText(bar.volume)}</span>
              </span>
            )}
            <span style={{ color }}>
              {sign}
              {fixed(change)} ({sign}
              {fixed(pct)}%)
            </span>
          </div>
        </div>
      </div>
      {!collapsed &&
        indicators.map((ind) => (
          <LegendRow
            key={ind.id}
            title={indicatorTitle(ind)}
            hidden={!!ind.hidden}
            values={indicatorValues(ind)}
            onToggle={() => updateIndicator(ind.id, { hidden: !ind.hidden })}
            onSettings={() => setIndicatorSettingsId(ind.id)}
            onRemove={() => removeIndicator(ind.id)}
          />
        ))}
      {!collapsed &&
        rowScripts.map((s) => <ScriptIndRow key={s.id} id={s.id} values={indicatorValues(s)} />)}
      {!collapsed && showConsole && <ConsoleScriptRow title={scriptTitle} values={scriptValues} />}
      {(indicators.length > 0 || rowScripts.length > 0 || showConsole) && (
        <button
          type="button"
          title={collapsed ? 'Show indicators' : 'Hide indicators'}
          aria-label={collapsed ? 'Show indicators' : 'Hide indicators'}
          onClick={() => setCollapsed((v) => !v)}
          className="pointer-events-auto icon-btn h-5 w-8 border border-border bg-bg/70 text-fg2 hover:text-strong"
        >
          <Icon
            name="chevron-up"
            size={14}
            style={{ transform: collapsed ? 'rotate(180deg)' : undefined }}
          />
        </button>
      )}
    </div>
  )
}, sameLegend)
