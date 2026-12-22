import { useCallback } from 'react'
import { createProjection, markerRadius } from '@tradingplus/chart-engine'
import type { Bar, Viewport } from '@tradingplus/chart-engine'
import type { ShapeUi } from '../state/store'
import { firstBarAtLeast, firstBarTime } from '../bars/barWindow'
import { cssColor, useScenePaint } from './SceneCanvas'
import type { ScenePainter } from './SceneCanvas'

interface ShapeOverlayProps {
  bars: Bar[]
  viewport: Viewport
  shapes: ShapeUi[]
  offset: number
}

/** plotshape()/plotchar() markers placed above the high or below the low of flagged bars. */
export function ShapeOverlay({ bars, viewport, shapes, offset }: ShapeOverlayProps) {
  const paint = useCallback<ScenePainter>(
    (ctx, width, height) => {
      const proj = createProjection(width, height, viewport)
      const step = bars.length > 1 ? bars[1].time - bars[0].time : 1
      const visibleCount = Math.max(1, Math.round((viewport.right - viewport.left) / step))
      const cwPx = Math.max(1, Math.min(240, (width / visibleCount) * 0.75))
      // shapes are emitted in bar order: start at the first one near the viewport and stop past its right edge
      const from = firstBarAtLeast(shapes, firstBarTime(bars, viewport.left) - offset - 1)
      for (let si = from; si < shapes.length; si++) {
        const s = shapes[si]
        const bar = bars[offset + s.bar]
        if (bar && bar.time > viewport.right) break
        if (!bar || bar.time < viewport.left) continue
        const below = s.loc === 'below'
        const x = proj.x(bar.time)
        const y =
          s.loc === 'abs' && s.y !== undefined && Number.isFinite(s.y)
            ? proj.y(s.y)
            : proj.y(below ? bar.low : bar.high) + (below ? 10 : -10)
        // size = pixel half-extent; an explicit numeric size always wins
        const r =
          typeof s.size === 'number'
            ? markerRadius(s.size, false, cwPx)
            : s.size === 'auto'
              ? markerRadius(0, true, cwPx)
              : markerRadius(5, false, cwPx, true)
        const r8 = r * 0.8
        ctx.beginPath()
        if (s.shape.includes('up')) {
          ctx.moveTo(x - r, y + r8)
          ctx.lineTo(x + r, y + r8)
          ctx.lineTo(x, y - r)
        } else if (s.shape.includes('down')) {
          ctx.moveTo(x - r, y - r8)
          ctx.lineTo(x + r, y - r8)
          ctx.lineTo(x, y + r)
        } else if (s.shape.includes('circle')) {
          ctx.arc(x, y, r, 0, Math.PI * 2)
        } else if (s.shape.includes('diamond')) {
          ctx.moveTo(x, y - r)
          ctx.lineTo(x + r, y)
          ctx.lineTo(x, y + r)
          ctx.lineTo(x - r, y)
        } else {
          ctx.rect(x - r, y - r, r * 2, r * 2)
        }
        ctx.closePath()
        ctx.fillStyle = cssColor(ctx, s.color)
        ctx.fill()
      }
    },
    [bars, viewport, shapes, offset]
  )
  useScenePaint(2, paint)
  return null
}
