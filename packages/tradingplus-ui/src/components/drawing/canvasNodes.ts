import type { Drawing, DrawingStyle } from '../../state/store'
import { cssColor } from '../SceneCanvas'
import { ALPHA, paintPill, themeRadius } from '../uniform'
import type { Tip } from './types'

const SANS = 'ui-sans-serif, system-ui, sans-serif'

/** Text with a background-coloured outline so it stays readable over candles. */
export function outlinedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string
): void {
  ctx.setLineDash([])
  ctx.lineJoin = 'round'
  ctx.lineWidth = 3
  ctx.strokeStyle = cssColor(ctx, 'var(--color-bg)')
  ctx.strokeText(text, x, y)
  ctx.fillStyle = cssColor(ctx, color)
  ctx.fillText(text, x, y)
}

export function paintTips(ctx: CanvasRenderingContext2D, tips: Tip[]): void {
  for (const t of tips) {
    const c = t.compact === true
    const fs = t.fs ?? (c ? 10 : 11)
    const lh = c ? fs + 2 : fs + 5
    const w = Math.max(...t.lines.map((l) => l.length)) * fs * (c ? 0.56 : 0.6) + (c ? 8 : 20)
    const h = t.lines.length * lh + (c ? 4 : 10)
    const y = t.mid ? t.y - h / 2 : t.above ? t.y - h : t.y
    if (t.fill !== 'none') {
      paintPill(ctx, t.x - w / 2, y, w, h, {
        fill: t.fill ?? 'var(--color-raised)',
        alpha: ALPHA.tip,
        radius: themeRadius(undefined, 4)
      })
    }
    ctx.font = '600 ' + fs + 'px ' + SANS
    ctx.textAlign = 'center'
    t.lines.forEach((line, j) => {
      const ty = y + (c ? 1 : 5) + fs + j * lh
      const color = t.color ?? 'var(--color-strong)'
      if (t.fill === 'none') outlinedText(ctx, line, t.x, ty, color)
      else {
        ctx.fillStyle = cssColor(ctx, color)
        ctx.fillText(line, t.x, ty)
      }
    })
  }
}

export function paintText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  align: CanvasTextAlign,
  d: Drawing,
  st: DrawingStyle
): void {
  const fs = st.fontSize ?? 13
  ctx.font =
    (st.italic ? 'italic ' : '') + (st.bold ? '700 ' : '400 ') + fs + 'px system-ui, sans-serif'
  ctx.textAlign = align
  text
    .split('\n')
    .forEach((line, i) => outlinedText(ctx, line, x, y + i * fs * 1.2, st.textColor ?? d.color))
}
