import { useCallback } from 'react'
import { createProjection } from '@tradingplus/chart-engine'
import type { Bar, Viewport } from '@tradingplus/chart-engine'
import type { TradeUi } from '../state/store'
import { useScenePaint } from './SceneCanvas'
import { execPainter, paintTrip } from './execPaint'
import { pnlColor } from './uniform'
import type { ScenePainter } from './SceneCanvas'

interface TradeOverlayProps {
  bars: Bar[]
  viewport: Viewport
  trades: TradeUi[]
  offset: number
}

/** Strategy trades, drawn exactly like the order marks (execPaint.ts). */
export function TradeOverlay({ bars, viewport, trades, offset }: TradeOverlayProps) {
  const paint = useCallback<ScenePainter>(
    (ctx, width, height) => {
      const n = bars.length
      if (n < 2) return
      const proj = createProjection(width, height, viewport)
      const last = bars[n - 1]
      for (const t of trades) {
        const eb = bars[offset + t.entryBar]
        const xb = t.open ? last : bars[offset + t.exitBar]
        if (!eb && !xb) continue
        const x1 = proj.x((eb ?? bars[0]).time)
        const x2 = proj.x((xb ?? bars[0]).time)
        if (x2 < 0 || x1 > width) continue
        const exit = t.open ? last.close : t.exitPrice
        paintTrip(ctx, x1, proj.y(t.entryPrice), x2, proj.y(exit), pnlColor(t.pnl))
      }

      const visible = Math.max(
        1,
        Math.round((viewport.right - viewport.left) / (bars[1].time - bars[0].time))
      )
      const mark = execPainter(ctx, proj, width / visible)
      const inView = (b: Bar | undefined): b is Bar =>
        !!b && b.time >= viewport.left && b.time <= viewport.right
      for (const t of trades) {
        const long = t.dir > 0
        const eb = bars[offset + t.entryBar]
        const xb = bars[offset + t.exitBar]
        if (inView(eb)) mark(eb, long ? 'BUY' : 'SELL', t.qty, t.entryPrice)
        if (!t.open && inView(xb)) mark(xb, long ? 'SELL' : 'BUY', t.qty, t.exitPrice)
      }
    },
    [bars, viewport, trades, offset]
  )
  useScenePaint(3, paint)
  return null
}
