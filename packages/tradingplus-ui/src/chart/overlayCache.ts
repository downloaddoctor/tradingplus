import type { Bar, OverlaySpec } from '@tradingplus/chart-engine'
import type { PlotSeriesUi } from '../state/store'
import { clipRuns, runOverlay, runsFor } from './overlayRuns'

interface Win {
  left: number
  right: number
}

/**
 * Clipped overlay polylines for console-script runs. Full-series columns are built once per
 * series identity (overlayRuns.ts); each call only binary-searches the window and returns views.
 */
export function scriptPlotOverlays(
  bars: Bar[],
  seriesList: PlotSeriesUi[],
  offset: number,
  win?: Win
): OverlaySpec[] {
  const out: OverlaySpec[] = []
  for (let k = 0; k < seriesList.length; k++) {
    const ps = seriesList[k]
    if (ps.values.length === 0) continue
    const runs = runsFor(bars, offset, ps.values, ps.colors, ps.color)
    clipRuns(runs, win?.left ?? 0, win?.right, !!win).forEach((r, j) => {
      out.push(runOverlay('plusscript-plot-' + k + '-' + j, r, ps))
    })
  }
  return out
}
