import { formatPrice } from '@tradingplus/chart-engine'
import { cssColor } from './SceneCanvas'
import { BOX_H, GRIP, TAG_PATH, boxPath, grip } from './tradeLinesLayout'
import { ALPHA, DASH, canvasFont, mix, paintPill } from './uniform'
import type { Cell, GroupLay } from './tradeLinesLayout'

// Canvas painting of the order / position lines (plot area and price axis); pure drawing from the computed layout.
export interface PaintState {
  lays: GroupLay[]
  chipX: number
  zone: string | null
  over: string | null
  drag: { id: string; price: number } | null
  fracOf: (price: number) => number
  visible: (price: number) => boolean
}

export function paintPlot(
  s: PaintState,
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number
): void {
  const { lays, chipX, zone, over, drag, fracOf, visible } = s
  if (lays.length === 0) return
  // cssColor can't resolve a var() with a fallback or an unknown name (empty string): never hand canvas an empty colour
  const col = (c: string) => cssColor(ctx, c) || cssColor(ctx, 'var(--color-orange)') || 'orange'
  const bg = col('var(--color-bg)')
  const on = col('var(--color-on-accent)')
  const muted = col('var(--color-muted)')
  const x0 = W - chipX
  const yOf = (p: number) => (1 - fracOf(p)) * H
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'

  const text = (c: Cell, x: number, y: number, color: string) => {
    ctx.fillStyle = color
    ctx.font = canvasFont(600, 11)
    ctx.fillText(c.text, x + 8, y + 0.5)
    if (c.sub) {
      const w = ctx.measureText(c.text).width
      ctx.font = canvasFont(600, 9)
      ctx.fillText(c.sub, x + 8 + w + 3, y + 0.5)
    }
  }

  // a line across the plot, dash-dot or solid
  const hline = (y: number, color: string, solid: boolean) => {
    ctx.strokeStyle = color
    ctx.lineWidth = 1
    ctx.setLineDash(solid ? [] : DASH.level)
    ctx.beginPath()
    ctx.moveTo(0, Math.round(y) + 0.5)
    ctx.lineTo(W, Math.round(y) + 0.5)
    ctx.stroke()
    ctx.setLineDash([])
  }

  const chip = (
    y: number,
    cells: Cell[],
    w: number,
    color: string,
    o: { pos?: boolean; glow?: boolean; grip?: boolean; labelColor?: string }
  ) => {
    const c = col(color)
    ctx.save()
    const ring = () => {
      ctx.globalAlpha = ALPHA.ring
      ctx.lineWidth = 5
      ctx.strokeStyle = c
      ctx.stroke()
      ctx.globalAlpha = 1
    }
    if (o.pos) {
      ctx.fillStyle = c
      boxPath(ctx, x0, y, w, false, false)
      if (o.glow) ring()
      ctx.fill()
      paintPill(ctx, x0 + cells[0].w, y - 8, cells[1].w - 2, 16, { fill: bg, radius: 4 })
    } else {
      // one outline for grip + chip + tip, so the ring follows the whole shape
      const gw = o.grip ? GRIP : 0
      ctx.fillStyle = bg
      boxPath(ctx, x0 - gw, y, w + gw, true, false)
      if (o.glow) ring()
      ctx.fill()
      ctx.lineWidth = 1
      ctx.strokeStyle = c
      ctx.stroke()
      if (o.grip) {
        ctx.fillStyle = c
        ctx.beginPath()
        ctx.roundRect(x0 - GRIP, y - BOX_H / 2, GRIP, BOX_H, [5, 0, 0, 5])
        ctx.fill()
      }
      ctx.beginPath()
      ctx.moveTo(x0 + cells[0].w + 0.5, y - 10)
      ctx.lineTo(x0 + cells[0].w + 0.5, y + 10)
      ctx.stroke()
    }
    ctx.restore()
    if (o.grip) {
      ctx.fillStyle = on
      grip(ctx, x0 - GRIP + 5, y)
    }
    text(cells[0], x0, y, o.pos ? on : c)
    text(cells[1] ?? cells[0], x0 + cells[0].w, y, col(o.labelColor ?? color))
  }

  const button = (cx: number, y: number, color: string, kind: 'x' | 'minus') => {
    const c = col(color)
    ctx.beginPath()
    ctx.arc(cx, y, 10, 0, Math.PI * 2)
    ctx.fillStyle = kind === 'x' ? c : bg
    ctx.fill()
    ctx.lineWidth = kind === 'x' ? 1.6 : 1.4
    if (kind === 'minus') {
      ctx.strokeStyle = c
      ctx.lineWidth = 1
      ctx.stroke()
      ctx.lineWidth = 1.6
    }
    ctx.strokeStyle = kind === 'x' ? on : c
    ctx.lineCap = 'round'
    ctx.beginPath()
    if (kind === 'x') {
      ctx.moveTo(cx - 3.5, y - 3.5)
      ctx.lineTo(cx + 3.5, y + 3.5)
      ctx.moveTo(cx + 3.5, y - 3.5)
      ctx.lineTo(cx - 3.5, y + 3.5)
    } else {
      ctx.moveTo(cx - 4, y)
      ctx.lineTo(cx + 4, y)
    }
    ctx.stroke()
    ctx.lineCap = 'butt'
  }

  for (const L of lays) {
    const { g } = L
    const isPos = g.key === 'pos'
    const dir = g.side === 'BUY' ? 1 : -1
    const entryVisible = visible(L.price)
    const y = yOf(L.price)

    // tint of the side a hovered TP / SL handle would go to
    for (const h of L.handles) {
      if (!L.active || zone !== h.id || drag || !entryVisible) continue
      const grad = ctx.createLinearGradient(0, y, 0, h.above ? y - 112 : y + 112)
      // color-mix gives the same tint as the old CSS gradient, and 'transparent' is always a valid stop
      grad.addColorStop(0, mix(col(h.color), 18))
      grad.addColorStop(1, 'transparent')
      ctx.fillStyle = grad
      ctx.fillRect(0, h.above ? y - 112 : y, W, 112)
    }

    // tint: the entry chip or line tints every level, a hovered level tints only its own side
    const mainHover =
      L.active && !L.levels.some((lv) => over === lv.id || drag?.id.startsWith(g.key + ':'))
    const lit = (id: string) => mainHover || over === id || drag?.id === id

    // tint between the entry line and each lit level (green TP, orange SL), painted under all chips
    for (const lv of L.levels) {
      if (!lit(lv.id) || L.price === lv.level) continue
      const a = Math.max(0, Math.min(H, yOf(L.price)))
      const b = Math.max(0, Math.min(H, yOf(lv.level)))
      // light while only hovered, stronger on the level being dragged
      ctx.globalAlpha = drag?.id === lv.id ? 0.16 : 0.07
      ctx.fillStyle = col(lv.color)
      ctx.fillRect(0, Math.min(a, b), W, Math.abs(a - b))
      ctx.globalAlpha = 1
    }

    for (const lv of L.levels) {
      if (!visible(lv.level)) continue
      const ly = yOf(lv.level)
      // all round buttons share one vertical axis (x0 - 30)
      hline(ly, col(lv.color), false)
      // hovering any part of the group puts all of its chips in the hover state
      const hot = L.active
      chip(ly, lv.cells, lv.w, lv.color, { glow: hot, grip: hot })
      if (hot) button(x0 - 30, ly, lv.color, 'minus')
    }

    if (!entryVisible) continue
    hline(y, col(g.color), isPos)
    chip(y, L.cells, L.w, g.color, {
      pos: isPos,
      glow: L.active,
      grip: L.active && !isPos && !!g.move,
      labelColor: g.labelColor
    })
    if (L.active && g.remove) button(x0 - 30, y, g.color, 'x')

    if (L.active) {
      for (const h of L.handles) {
        // while it is dragged the level chip follows the pointer, so the handle itself is not drawn
        if (drag?.id === h.id) continue
        const hy = h.above ? y - 36 : y + 16
        const hot = zone === h.id || drag?.id === h.id
        ctx.save()
        ctx.translate(x0 + 2, hy)
        const p = new Path2D(TAG_PATH)
        if (hot) {
          ctx.globalAlpha = ALPHA.ring
          ctx.lineWidth = 5
          ctx.strokeStyle = col(h.color)
          ctx.stroke(p)
          ctx.globalAlpha = 1
        }
        ctx.fillStyle = bg
        ctx.strokeStyle = hot ? col(h.color) : muted
        ctx.lineWidth = 1
        ctx.fill(p)
        ctx.stroke(p)
        ctx.restore()
        const tc = hot ? col(h.color) : muted
        ctx.fillStyle = tc
        grip(ctx, x0 + 2 + 9, hy + 10)
        ctx.font = canvasFont(500, 11)
        ctx.fillText(h.short, x0 + 2 + 18, hy + 10.5)
      }
    }
    void dir
  }
}

export function paintPrice(
  s: PaintState,
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number
): void {
  const { lays, fracOf, visible } = s
  if (lays.length === 0) return
  const bg = cssColor(ctx, 'var(--color-bg)')
  const on = cssColor(ctx, 'var(--color-on-accent)')
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.font = canvasFont(600, 11)
  const tag = (price: number, color: string, solid: boolean) => {
    if (!visible(price)) return
    const y = Math.round((1 - fracOf(price)) * H)
    const c = cssColor(ctx, color)
    ctx.fillStyle = solid ? c : bg
    ctx.fillRect(0, y - 10, W, BOX_H)
    if (!solid) {
      ctx.strokeStyle = c
      ctx.lineWidth = 1
      ctx.strokeRect(0.5, y - 9.5, W - 1, BOX_H - 1)
    }
    ctx.fillStyle = solid ? on : c
    ctx.fillText(formatPrice(price), 8, y + 0.5)
  }
  for (const L of lays) {
    tag(L.price, L.g.color, L.g.key === 'pos')
    for (const lv of L.levels) tag(lv.level, lv.color, false)
  }
}
