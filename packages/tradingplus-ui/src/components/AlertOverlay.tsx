import { useCallback } from 'react'
import { createProjection } from '@tradingplus/chart-engine'
import type { Bar, Viewport } from '@tradingplus/chart-engine'
import { useStore } from '../state/store'
import { cssColor, useScenePaint } from './SceneCanvas'
import type { ScenePainter } from './SceneCanvas'

interface AlertOverlayProps {
  bars: Bar[]
  viewport: Viewport
  alerts: { bar: number; title: string }[]
  offset: number
}

/** alertcondition() markers: small amber triangles along the chart bottom. */
export function AlertOverlay({ bars, viewport, alerts, offset }: AlertOverlayProps) {
  const showLines = useStore((s) => s.canvasSettings.alertLines)
  const color = useStore((s) => s.canvasSettings.alertLinesColor)
  const onlyActive = useStore((s) => s.canvasSettings.alertsOnlyActive)
  const paint = useCallback<ScenePainter>(
    (ctx, width, height) => {
      if (!showLines) return
      const proj = createProjection(width, height, viewport)
      // only active = the latest firing of each alert title
      const lastByTitle = new Map<string, number>()
      alerts.forEach((a, i) => lastByTitle.set(a.title, i))
      ctx.fillStyle = cssColor(ctx, color)
      alerts.forEach((a, i) => {
        if (onlyActive && lastByTitle.get(a.title) !== i) return
        const bar = bars[offset + a.bar]
        if (!bar || bar.time < viewport.left || bar.time > viewport.right) return
        const x = proj.x(bar.time)
        ctx.beginPath()
        ctx.moveTo(x - 4, height - 4)
        ctx.lineTo(x + 4, height - 4)
        ctx.lineTo(x, height - 12)
        ctx.closePath()
        ctx.fill()
      })
    },
    [bars, viewport, alerts, offset, showLines, color, onlyActive]
  )
  useScenePaint(5, paint)
  return null
}
