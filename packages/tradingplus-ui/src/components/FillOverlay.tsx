import { useMemo } from 'react'
import type { Bar, ShadeSpec, Viewport } from '@tradingplus/chart-engine'
import type { FillUi, PlotSeriesUi } from '../state/store'
import { splitColor, useChartShades } from './shades'

interface FillOverlayProps {
  bars: Bar[]
  /** unused: bands are in data space and the renderer culls to the view */
  viewport?: Viewport
  series: PlotSeriesUi[]
  fills: FillUi[]
  offset: number
}

/** Pine-style fill(): translucent band between two plotted series, drawn by the WebGL pass behind the candles. */
export function FillOverlay({ bars, series, fills, offset }: FillOverlayProps) {
  const specs = useMemo(() => {
    const out: ShadeSpec[] = []
    for (const f of fills) {
      const sa = series[f.a]
      const sb = series[f.b]
      if (!sa || !sb) continue
      const n = Math.min(sa.values.length, sb.values.length)
      let quads: number[] = []
      let color = f.color
      let have = false
      let pt = 0
      let pa = 0
      let pb = 0
      const flush = () => {
        if (quads.length) out.push({ ...splitColor(color, 0.3), quads })
        quads = []
        have = false
      }
      for (let i = 0; i < n; i++) {
        const bar = bars[offset + i]
        const va = sa.values[i]
        const vb = sb.values[i]
        if (
          !bar ||
          !Number.isFinite(va) ||
          !Number.isFinite(vb) ||
          (f.shown && f.shown[i] === false)
        ) {
          flush()
          continue
        }
        if (!have) color = f.colors?.[i] ?? f.color
        else quads.push(pt, bar.time, pa, pb, va, vb)
        pt = bar.time
        pa = va
        pb = vb
        have = true
      }
      flush()
    }
    return out
  }, [bars, series, fills, offset])
  useChartShades(specs)
  return null
}
