import type { createProjection, Bar } from '@tradingplus/chart-engine'
import { cssColor } from './SceneCanvas'
import { ALPHA, DASH, canvasFont, paintArrow, paintPill, sideColor } from './uniform'
import type { SideName } from './uniform'

// THE look of executions on the chart, shared by order marks and strategy trades.

type Projection = ReturnType<typeof createProjection>

/** A round trip: tinted box, level line from the entry to the exit time, then a plumb line to the exit price. */
export function paintTrip(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string
): void {
  const c = cssColor(ctx, color)
  ctx.save()
  ctx.globalAlpha = ALPHA.tint
  ctx.fillStyle = c
  ctx.fillRect(x1, Math.min(y1, y2), x2 - x1, Math.abs(y2 - y1))
  ctx.globalAlpha = 1
  ctx.strokeStyle = c
  ctx.lineWidth = 1.5
  ctx.setLineDash(DASH.trade)
  ctx.beginPath()
  ctx.moveTo(x1, y1)
  ctx.lineTo(x2, y1)
  ctx.lineTo(x2, y2)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.fillStyle = c
  for (const [dx, dy] of [
    [x1, y1],
    [x2, y2]
  ]) {
    ctx.beginPath()
    ctx.arc(dx, dy, 3, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

/**
 * Painter of execution marks: arrow under the low for buys, over the high for sells, with a
 * B/S, qty and price pill. Marks of one candle side stack, so make one painter per paint.
 */
export function execPainter(ctx: CanvasRenderingContext2D, proj: Projection, cw: number) {
  const stack = new Map<string, number>()
  return (b: Bar, side: SideName, qty?: number, price?: number): void => {
    const buy = side === 'BUY'
    const k = b.time + (buy ? 'b' : 's')
    // stack = distance from the candle where the next label of this side starts: each label gets its own height plus a small gap
    const next = stack.get(k)
    const first = next === undefined
    const labelH = cw < 5 ? 0 : cw >= 10 && price !== undefined ? 28 : 16
    const base = first ? 8 : next
    stack.set(k, cw < 5 ? base + 18 : base + (first ? 16 : 0) + labelH + 4)
    const dir = buy ? 1 : -1
    const x = proj.x(b.time)
    // only the order nearest the candle gets an arrow; stacked ones keep just their label, a small gap apart
    const y = proj.y(buy ? b.low : b.high) + dir * base
    const color = cssColor(ctx, sideColor(side))
    // without labels every stacked order keeps its own arrow
    if (first || cw < 5) paintArrow(ctx, x, y, dir, color)
    if (cw < 5) return
    // pill label: coloured BUY/SELL tag, then qty and price on a themed chip with a coloured border
    const body = qty === undefined ? '' : String(Math.round(qty * 100) / 100)
    const pr = price === undefined ? '' : String(Math.round(price * 100) / 100)
    const tag = buy ? 'B' : 'S'
    const sub = cw >= 10 && pr ? '@ ' + pr : ''
    ctx.save()
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.font = canvasFont('bold', 10)
    const tw = ctx.measureText(tag).width
    ctx.font = canvasFont(400, 10)
    const bw = ctx.measureText(body).width
    const sw = sub ? ctx.measureText(sub).width : 0
    const gw = tw + (body ? bw + 5 : 0)
    const w = Math.round(Math.max(gw, sw) + 16)
    const h = sub ? 28 : 16
    const ty = sub ? 0 : 0.5
    const px = Math.round(x - w / 2)
    const off = first ? 16 : 0
    const py = Math.round(dir > 0 ? y + off : y - off - h)
    paintPill(ctx, px, py, w, h, { fill: 'var(--color-bg)', stroke: color, alpha: ALPHA.chip })
    ctx.fillStyle = color
    ctx.font = canvasFont('bold', 10)
    const row1 = sub ? py + 9 : py + h / 2 + ty
    ctx.fillText(tag, x - gw / 2, row1)
    ctx.fillStyle = cssColor(ctx, 'var(--color-fg)')
    ctx.font = canvasFont(400, 10)
    if (sub) ctx.fillText(sub, x - sw / 2, py + h - 9)
    if (body) ctx.fillText(body, x - gw / 2 + tw + 5, row1)
    ctx.restore()
  }
}
