import { useMemo } from 'react'
import type { Bar, ShadeSpec, Viewport } from '@tradingplus/chart-engine'
import { splitColor, useChartShades } from './shades'

interface BgColorOverlayProps {
  bars: Bar[]
  /** unused: bands are in data space and the renderer culls to the view */
  viewport?: Viewport
  bgcolors: { bar: number; color: string }[]
  offset: number
  barSeconds: number
}

/** Pine-style bgcolor(): translucent full-height bands on script-flagged bars, drawn by the WebGL pass behind the candles. */
export function BgColorOverlay({ bars, bgcolors, offset, barSeconds }: BgColorOverlayProps) {
  const specs = useMemo(() => {
    const byColor = new Map<string, number[]>()
    for (const b of bgcolors) {
      const bar = bars[offset + b.bar]
      if (!bar) continue
      let q = byColor.get(b.color)
      if (!q) byColor.set(b.color, (q = []))
      const t1 = bar.time - barSeconds / 2
      q.push(t1, t1 + barSeconds, Infinity, -Infinity, Infinity, -Infinity)
    }
    const out: ShadeSpec[] = []
    for (const [color, quads] of byColor) out.push({ ...splitColor(color, 0.15), quads })
    return out
  }, [bars, bgcolors, offset, barSeconds])
  useChartShades(specs)
  return null
}
