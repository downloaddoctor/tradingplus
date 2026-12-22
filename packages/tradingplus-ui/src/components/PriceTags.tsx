import { useEffect, useState } from 'react'
import { visibleInterval } from '../data'
import { formatPrice, visibleWindow } from '@tradingplus/chart-engine'
import type { Bar, Viewport } from '@tradingplus/chart-engine'
import { ScenePaint, cssColor } from './SceneCanvas'
import { canvasFont } from './uniform'

/** Time left until the forming candle closes; '' when the candle is more than a day old. */
function countdownText(barTime: number, step: number): string {
  const age = Date.now() / 1000 - barTime
  if (age > 86400) return ''
  const left = Math.floor(step - (((age % step) + step) % step))
  const pad = (x: number) => String(x).padStart(2, '0')
  const h = Math.floor(left / 3600)
  const m = Math.floor((left % 3600) / 60)
  return (h > 0 ? h + ':' + pad(m) : pad(m)) + ':' + pad(left % 60)
}

/** Last-price tag (with countdown) and, when scrolled back, the last visible close. Mount in the price axis SceneCanvas. */
export function PriceTags({
  viewport,
  bars,
  step,
  countdown
}: {
  viewport: Viewport
  bars: Bar[]
  step: number
  countdown: boolean
}) {
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!countdown) return
    return visibleInterval(() => setTick((t) => t + 1), 1000)
  }, [countdown])

  return (
    <ScenePaint
      z={1}
      region="price"
      paint={(ctx, width, height) => {
        const newest = bars[bars.length - 1]
        if (!newest) return
        const span = viewport.top - viewport.bottom || 1
        ctx.textBaseline = 'middle'
        const tag = (bar: Bar, filled: boolean, sub: string) => {
          const frac = (bar.close - viewport.bottom) / span
          if (!Number.isFinite(frac) || frac < 0 || frac > 1) return
          const color = cssColor(
            ctx,
            bar.close >= bar.open ? 'var(--color-up)' : 'var(--color-down)'
          )
          const h = sub ? 30 : 18
          const top = (1 - frac) * height - h / 2
          ctx.fillStyle = filled ? color : cssColor(ctx, 'var(--color-bg)')
          ctx.fillRect(0, top, width, h)
          if (!filled) {
            ctx.strokeStyle = color
            ctx.lineWidth = 1
            ctx.strokeRect(0.5, top + 0.5, width - 1, h - 1)
          }
          ctx.fillStyle = filled ? cssColor(ctx, 'var(--color-on-accent)') : color
          ctx.font = canvasFont(600, 11)
          ctx.fillText(formatPrice(bar.close), 9, top + 9)
          if (!sub) return
          ctx.font = canvasFont(400, 10)
          ctx.fillText(sub, 9, top + 23)
        }
        if (viewport.right < newest.time) {
          const { end } = visibleWindow(bars, viewport.left, viewport.right)
          if (end > 0) tag(bars[end - 1], false, '')
        }
        tag(newest, true, countdown ? countdownText(newest.rt ?? newest.time, step) : '')
      }}
    />
  )
}
