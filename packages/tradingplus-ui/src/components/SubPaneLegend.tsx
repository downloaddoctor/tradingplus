import type { Bar } from '@tradingplus/chart-engine'
import { useCrosshairBarTime } from '../chart/crosshairStore'
import type { PlotSeriesUi } from '../state/store'
import { ConsoleScriptRow, ScriptIndRow } from './ScriptLegendRows'
import type { LegendValues } from './ScriptLegendRows'

interface SubPaneLegendProps {
  bars: Bar[]
  series: PlotSeriesUi[]
  offset: number
  // script indicator id; absent = the console script (then title is used)
  indId?: string
  title?: string
}

/** Index of the last bar at or before time t (latest bar when t is null). */
function indexAt(bars: Bar[], t: number | null): number {
  if (bars.length === 0) return -1
  if (t === null) return bars.length - 1
  let lo = 0
  let hi = bars.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (bars[mid].time <= t) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** The legend row of one sub pane: title, values at the crosshair, hide/settings/remove. */
export function SubPaneLegend({ bars, series, offset, indId, title }: SubPaneLegendProps) {
  const hoverTime = useCrosshairBarTime(bars)
  const si = indexAt(bars, hoverTime) - offset
  const values = series
    .map((ps) => ({ v: ps.values[si], c: ps.colors?.[si] ?? ps.color }))
    .filter((x) => typeof x.v === 'number' && Number.isFinite(x.v))
    .slice(0, 10) as LegendValues
  return (
    <div className="pointer-events-none absolute left-2 top-1 z-[var(--z-hud)] select-none">
      {indId !== undefined ? (
        <ScriptIndRow id={indId} values={values} />
      ) : (
        <ConsoleScriptRow title={title ?? 'Script'} values={values} />
      )}
    </div>
  )
}
