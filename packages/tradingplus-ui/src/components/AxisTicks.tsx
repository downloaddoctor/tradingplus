import { useCallback } from 'react'
import { formatPrice } from '@tradingplus/chart-engine'
import type { AxisTick, Viewport } from '@tradingplus/chart-engine'
import { cssColor, useScenePaint } from './SceneCanvas'
import { canvasFont } from './uniform'
import type { ScenePainter } from './SceneCanvas'

interface TickStyle {
  textSize: number
  textColor: string
}

/** Price axis labels (region 'price'); `precision` only forces a repaint when the label format changes. */
export function PriceTicks({
  viewport,
  ticks,
  textSize,
  textColor,
  precision
}: TickStyle & { viewport: Viewport; ticks: number[]; precision: string }) {
  const paint = useCallback<ScenePainter>(
    (ctx, _width, height) => {
      ctx.font = canvasFont(400, textSize)
      ctx.fillStyle = cssColor(ctx, 'var(--axis-fg)') || textColor
      ctx.textBaseline = 'middle'
      const span = viewport.top - viewport.bottom || 1
      for (const v of ticks) {
        ctx.fillText(formatPrice(v), 8, (1 - (v - viewport.bottom) / span) * height)
      }
    },
    [viewport, ticks, textSize, textColor, precision]
  )
  useScenePaint(0, paint, { region: 'price' })
  return null
}

/** Time axis labels (region 'time'). */
export function TimeTicks({
  viewport,
  ticks,
  textSize,
  textColor
}: TickStyle & { viewport: Viewport; ticks: AxisTick[] }) {
  const paint = useCallback<ScenePainter>(
    (ctx, width, height) => {
      ctx.fillStyle = cssColor(ctx, 'var(--axis-fg)') || textColor
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      const span = viewport.right - viewport.left || 1
      for (const { t, label, major } of ticks) {
        ctx.font = canvasFont(major ? 600 : 400, textSize)
        ctx.fillText(label, ((t - viewport.left) / span) * width, height / 2)
      }
    },
    [viewport, ticks, textSize, textColor]
  )
  useScenePaint(0, paint, { region: 'time' })
  return null
}
