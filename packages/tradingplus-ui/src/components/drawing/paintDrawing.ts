import { chartTime, fractionPrice } from '@tradingplus/chart-engine'
import type { Bar, Viewport } from '@tradingplus/chart-engine'
import type { Drawing, DrawingPoint, ToolType } from '../../state/store'
import { TOOL_CAPS, resolveStyle } from '../../state/drawingStyle'
import { cssColor } from '../SceneCanvas'
import { ALPHA } from '../uniform'
import { outlinedText, paintText, paintTips } from './canvasNodes'
import { buildGeometry, lsLevels } from './geometry'
import type { HDef, Px } from './types'

// Canvas painting of committed drawings: shapes, the long/short outcome path, labels, text and handles.
export function createDrawingPainter({
  bars,
  viewport,
  width,
  height,
  selectedId,
  selectedIds,
  lockAll,
  handleBg,
  toPx,
  handleDefs,
  geoOf
}: {
  bars: Bar[]
  viewport: Viewport
  width: number
  height: number
  selectedId: string | null
  selectedIds: string[]
  lockAll: boolean
  handleBg: string
  toPx: (p: DrawingPoint) => Px
  handleDefs: (d: Drawing) => HDef[]
  geoOf: (
    kind: ToolType,
    pts: Px[],
    st: ReturnType<typeof resolveStyle>,
    selected: boolean
  ) => ReturnType<typeof buildGeometry>
}) {
  const isSelectedId = (id: string) =>
    id === selectedId || (selectedId !== null && selectedIds.includes(id))

  const paintShapes = (
    ctx: CanvasRenderingContext2D,
    geo: ReturnType<typeof buildGeometry>,
    st: ReturnType<typeof resolveStyle>,
    color: string,
    lineWidth: number
  ) => {
    for (const f of geo.fills) {
      ctx.globalAlpha = st.fillOpacity ?? ALPHA.tint
      ctx.fillStyle = cssColor(ctx, f.color ?? st.fillColor ?? color)
      ctx.beginPath()
      for (const p of f.pts) ctx.lineTo(p.x, p.y)
      ctx.closePath()
      ctx.fill()
    }
    ctx.globalAlpha = 1
    for (const s of geo.segs) {
      const dot = s.dot ?? !!st.dot
      const dash = s.dash ?? st.dash
      ctx.strokeStyle = cssColor(ctx, s.color ?? color)
      ctx.lineWidth = s.width ?? lineWidth
      ctx.lineCap = dot ? 'round' : 'butt'
      ctx.setLineDash(dot ? [1, 5] : dash ? [5, 4] : [])
      ctx.beginPath()
      ctx.moveTo(s.x1, s.y1)
      ctx.lineTo(s.x2, s.y2)
      ctx.stroke()
    }
    ctx.setLineDash([])
  }

  // real outcome of a long / short box: the closes after the entry, cut where the target or the stop was touched first
  const paintLsPath = (ctx: CanvasRenderingContext2D, d: Drawing, pts: Px[]) => {
    if ((d.tool !== 'long' && d.tool !== 'short') || pts.length < 2 || d.points.length < 2) return
    const long = d.tool === 'long'
    const lv = lsLevels(d.tool, pts[0].y, pts[1].y, pts[2]?.y)
    const priceOf = (y: number) => fractionPrice(viewport, 1 - y / height)
    const tp = priceOf(lv.tgt)
    const sp = priceOf(lv.stp)
    const entry = d.points[0].price
    if (tp === entry || sp === entry) return
    const t0 = chartTime(Math.min(d.points[0].time, d.points[1].time))
    const t1 = chartTime(Math.max(d.points[0].time, d.points[1].time))
    // the trade only starts once price has touched the entry; before that nothing is drawn
    const path: DrawingPoint[] = []
    let hit: 'target' | 'stop' | null = null
    for (const b of bars) {
      if (b.time < t0) continue
      if (b.time > t1) break
      const started = path.length > 0
      if (!started) {
        if (b.low > entry || b.high < entry) continue
        path.push({ ...d.points[0], time: b.rt ?? b.time, price: entry })
      }
      const stopHit = long ? b.low <= sp : b.high >= sp
      const tgtHit = long ? b.high >= tp : b.low <= tp
      if (stopHit || tgtHit) {
        hit = stopHit ? 'stop' : 'target'
        path.push({ ...d.points[0], time: b.rt ?? b.time, price: stopHit ? sp : tp })
        break
      }
      path.push({ ...d.points[0], time: b.rt ?? b.time, price: b.close })
    }
    if (path.length < 2) return
    const color =
      hit === 'target'
        ? 'var(--color-up)'
        : hit === 'stop'
          ? 'var(--color-down)'
          : 'var(--color-fg)'
    const px = path.map(toPx)
    ctx.save()
    ctx.strokeStyle = cssColor(ctx, color)
    ctx.fillStyle = cssColor(ctx, color)
    // area between the entry line and the real price path
    ctx.globalAlpha = ALPHA.area
    ctx.beginPath()
    px.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
    ctx.lineTo(px[px.length - 1].x, px[0].y)
    ctx.lineTo(px[0].x, px[0].y)
    ctx.closePath()
    ctx.fill()
    ctx.globalAlpha = 1
    const end = px[px.length - 1]
    ctx.beginPath()
    ctx.arc(end.x, end.y, 3.5, 0, Math.PI * 2)
    ctx.fill()
    const endPrice = path[path.length - 1].price
    const pct = ((endPrice - entry) / entry) * 100 * (long ? 1 : -1)
    ctx.font = '10px ui-monospace, monospace'
    ctx.textAlign = 'left'
    ctx.fillText(
      (hit === 'target' ? 'Target ' : hit === 'stop' ? 'Stop ' : 'Open ') +
        (pct >= 0 ? '+' : '') +
        pct.toFixed(2) +
        '%',
      end.x + 7,
      end.y - 6
    )
    ctx.restore()
  }

  const paintDrawing = (ctx: CanvasRenderingContext2D, d: Drawing) => {
    const st = resolveStyle(d)
    const pts = d.points.map(toPx)
    const isSel = isSelectedId(d.id)
    const geo = geoOf(d.tool, pts, st, isSel)
    paintShapes(ctx, geo, st, d.color, isSel ? st.width + 0.5 : st.width)
    paintLsPath(ctx, d, pts)
    ctx.font = '10px ui-monospace, monospace'
    for (const lb of geo.labels) {
      ctx.textAlign = lb.anchor === 'end' ? 'right' : 'left'
      outlinedText(ctx, lb.text, lb.x, lb.y, lb.color ?? 'var(--color-fg)')
    }
    paintTips(ctx, geo.tips)

    if (d.text && d.tool === 'rect' && pts.length === 2) {
      const fs = st.fontSize ?? 13
      const lines = d.text.split('\n').length
      const xl = Math.min(pts[0].x, pts[1].x)
      const xr = Math.max(pts[0].x, pts[1].x)
      const yt = Math.min(pts[0].y, pts[1].y)
      const yb = Math.max(pts[0].y, pts[1].y)
      const L = st.extend === 'left' || st.extend === 'both' ? 0 : xl
      const R = st.extend === 'right' || st.extend === 'both' ? width : xr
      const ha = st.hAlign ?? 'center'
      const va = st.vAlign ?? 'middle'
      const x = ha === 'left' ? L + 6 : ha === 'right' ? R - 6 : (L + R) / 2
      const y =
        va === 'top'
          ? yt + fs + 4
          : va === 'bottom'
            ? yb - 6 - (lines - 1) * fs * 1.2
            : (yt + yb) / 2 - ((lines - 1) * fs * 1.2) / 2 + fs * 0.35
      paintText(
        ctx,
        d.text,
        x,
        y,
        ha === 'left' ? 'left' : ha === 'right' ? 'right' : 'center',
        d,
        st
      )
    } else if (d.text && TOOL_CAPS[d.tool].text && d.tool !== 'rect' && geo.segs.length > 0) {
      const s0 = geo.segs[0]
      const mx = Math.min(Math.max((s0.x1 + s0.x2) / 2, 24), Math.max(24, width - 24))
      paintText(ctx, d.text, mx, (s0.y1 + s0.y2) / 2 - 6, 'center', d, st)
    }
  }

  const paintHandles = (ctx: CanvasRenderingContext2D, d: Drawing) => {
    if (!(d.id === selectedId || selectedIds.includes(d.id))) return
    const locked = !!d.locked || lockAll
    const half = locked ? 3 : 5
    ctx.fillStyle = cssColor(ctx, handleBg)
    ctx.strokeStyle = cssColor(ctx, 'var(--color-accent)')
    ctx.lineWidth = 2
    for (const h of handleDefs(d)) {
      ctx.beginPath()
      if (h.shape === 'circle') ctx.arc(h.x, h.y, locked ? 3.5 : 5.5, 0, Math.PI * 2)
      else
        ctx.roundRect(
          h.x - half,
          h.y - half,
          half * 2,
          half * 2,
          h.shape === 'square' || locked ? 1 : 2
        )
      ctx.fill()
      ctx.stroke()
    }
  }

  return { paintShapes, paintDrawing, paintHandles }
}
