import { COLOR } from '../../state/tokens'
import type { DrawingStyle, ExtendMode, ToolType } from '../../state/store'
import { defaultLevels } from '../../state/drawingStyle'
import type { Px, Geo } from './types'

const group = (n: number): string =>
  n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export const BIG = 5000

function fmtDur(sec: number): string {
  const m = Math.round(sec / 60)
  const d = Math.floor(m / 1440)
  const h = Math.floor((m % 1440) / 60)
  const mm = m % 60
  const parts = [d ? d + 'd' : '', h ? h + 'h' : '', mm ? mm + 'm' : ''].filter(Boolean)
  return parts.length ? parts.join(' ') : '0m'
}

// Position tools: long = target above entry and stop below; short = target below entry and stop above (pixel y grows downward).
export function lsLevels(
  tool: ToolType,
  ent: number,
  rawTgt: number,
  rawStp: number | undefined
): { tgt: number; stp: number } {
  const long = tool === 'long'
  const tgt = long ? Math.min(rawTgt, ent) : Math.max(rawTgt, ent)
  const stp0 = rawStp ?? ent - (tgt - ent) / 2
  return { tgt, stp: long ? Math.max(stp0, ent) : Math.min(stp0, ent) }
}

export function pointInPoly(x: number, y: number, pts: Px[]): boolean {
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i]
    const b = pts[j]
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

export function distToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1
  const dy = y2 - y1
  const len2 = dx * dx + dy * dy
  let t = len2 === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / len2
  t = Math.max(0, Math.min(1, t))
  const x = x1 + t * dx
  const y = y1 + t * dy
  return Math.hypot(px - x, py - y)
}

// Extends a line past its endpoints ('left' = toward the leftmost point, 'right' = toward the rightmost).
// The extension runs until x is BIG px beyond the viewport edge, so it never ends on screen however far the anchors are panned or zoomed off.
function extendLine(a: Px, b: Px, mode: ExtendMode | undefined, w: number): [Px, Px] {
  if (!mode || mode === 'none') return [a, b]
  const [l, r] = a.x <= b.x ? [a, b] : [b, a]
  const dx = r.x - l.x
  const dy = r.y - l.y
  const len = Math.hypot(dx, dy)
  if (len < 1e-9) return [a, b]
  const ux = dx / len
  const uy = dy / len
  const far = (from: number, to: number) =>
    Math.abs(ux) > 1e-9 ? Math.min(Math.max((to - from) / ux, 0), 1e7) : 1e5
  const tl = far(-BIG, l.x)
  const tr = far(r.x, w + BIG)
  const s = mode === 'left' || mode === 'both' ? { x: l.x - ux * tl, y: l.y - uy * tl } : l
  const e = mode === 'right' || mode === 'both' ? { x: r.x + ux * tr, y: r.y + uy * tr } : r
  return [s, e]
}

/**
 * Builds the geometry (line segments, filled polygons, labels) of a drawing in pixel space.
 * Used both for SVG rendering and for hit-testing, so the two can never drift.
 */
export function buildGeometry(
  tool: ToolType,
  pts: Px[],
  w: number,
  h: number,
  style?: DrawingStyle,
  priceAt?: (y: number) => number,
  timeAt?: (x: number) => number,
  barSec?: number,
  selected?: boolean
): Geo {
  const geo: Geo = { segs: [], fills: [], labels: [], tips: [] }
  if (pts.length === 0) return geo
  const p0 = pts[0]
  const ext = style?.extend

  if (tool === 'hline') {
    geo.segs.push({ x1: 0, y1: p0.y, x2: w, y2: p0.y })
    return geo
  }
  if (tool === 'vline') {
    geo.segs.push({ x1: p0.x, y1: 0, x2: p0.x, y2: h })
    return geo
  }
  if (pts.length < 2) return geo

  const p1 = pts[1]

  if (tool === 'trendline') {
    const [a, b] = extendLine(p0, p1, ext, w)
    geo.segs.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y })
    return geo
  }

  if (tool === 'path') {
    for (let i = 0; i + 1 < pts.length; i++) {
      geo.segs.push({ x1: pts[i].x, y1: pts[i].y, x2: pts[i + 1].x, y2: pts[i + 1].y })
    }
    // arrow head at the last point, aimed along the last non-degenerate segment
    for (let i = pts.length - 1; i > 0; i--) {
      const dx = pts[i].x - pts[i - 1].x
      const dy = pts[i].y - pts[i - 1].y
      const len = Math.hypot(dx, dy)
      if (len < 1) continue
      const ux = dx / len
      const uy = dy / len
      const hl = Math.min(14, len)
      const hw = hl * 0.5
      const tip = pts[pts.length - 1]
      const bx = tip.x - ux * hl
      const by = tip.y - uy * hl
      geo.segs.push({ x1: tip.x, y1: tip.y, x2: bx - uy * hw, y2: by + ux * hw })
      geo.segs.push({ x1: tip.x, y1: tip.y, x2: bx + uy * hw, y2: by - ux * hw })
      break
    }
    return geo
  }

  if (tool === 'dateprice') {
    const xl = Math.min(p0.x, p1.x)
    const xr = Math.max(p0.x, p1.x)
    const yt = Math.min(p0.y, p1.y)
    const yb = Math.max(p0.y, p1.y)
    const up = p1.y <= p0.y
    const right = p1.x >= p0.x
    const bcol = style?.borderColor ?? COLOR.accent
    const xm = (xl + xr) / 2
    const ym = (yt + yb) / 2
    if (style?.fill !== false) {
      geo.fills.push({
        color: style?.fillColor ?? COLOR.accent,
        pts: [
          { x: xl, y: yt },
          { x: xr, y: yt },
          { x: xr, y: yb },
          { x: xl, y: yb }
        ]
      })
    }
    if (style?.border !== false) {
      geo.segs.push({ x1: xl, y1: yt, x2: xr, y2: yt, color: bcol, dash: false })
      geo.segs.push({ x1: xl, y1: yb, x2: xr, y2: yb, color: bcol, dash: false })
      geo.segs.push({ x1: xl, y1: yt, x2: xl, y2: yb, color: bcol, dash: false })
      geo.segs.push({ x1: xr, y1: yt, x2: xr, y2: yb, color: bcol, dash: false })
    }
    const vy0 = up ? yb : yt
    const vy1 = up ? yt : yb
    const vs = up ? 1 : -1
    geo.segs.push({ x1: xm, y1: vy0, x2: xm, y2: vy1 })
    geo.segs.push({ x1: xm, y1: vy1, x2: xm - 7, y2: vy1 + 9 * vs })
    geo.segs.push({ x1: xm, y1: vy1, x2: xm + 7, y2: vy1 + 9 * vs })
    const hx0 = right ? xl : xr
    const hx1 = right ? xr : xl
    const hs = right ? -1 : 1
    geo.segs.push({ x1: hx0, y1: ym, x2: hx1, y2: ym })
    geo.segs.push({ x1: hx1, y1: ym, x2: hx1 + 9 * hs, y2: ym - 7 })
    geo.segs.push({ x1: hx1, y1: ym, x2: hx1 + 9 * hs, y2: ym + 7 })
    if (priceAt) {
      const a = priceAt(p0.y)
      const b = priceAt(p1.y)
      const diff = b - a
      const pct = a !== 0 ? (diff / a) * 100 : 0
      const lines = [group(diff) + ' (' + pct.toFixed(2) + '%)']
      if (timeAt && barSec && barSec > 0) {
        const dt = Math.abs(timeAt(p1.x) - timeAt(p0.x))
        const n = Math.round(dt / barSec)
        lines.push(n + ' bars, ' + fmtDur(dt))
      }
      const stats = style?.stats ?? 'both'
      const shown =
        stats === 'price'
          ? lines.slice(0, 1)
          : stats === 'bars' && lines.length > 1
            ? lines.slice(1)
            : lines
      geo.tips.push({
        x: xm,
        y: up ? yt - 6 : yb + 6,
        above: up,
        lines: shown,
        fill: style?.labelBg === false ? 'none' : (style?.labelBgColor ?? COLOR.raised),
        color: style?.labelColor ?? COLOR.white,
        fs: style?.fontSize ?? 12
      })
    }
    return geo
  }

  if (tool === 'long' || tool === 'short') {
    const xl = Math.min(p0.x, p1.x)
    const xr = Math.max(p0.x, p1.x)
    const ent = p0.y
    const { tgt, stp } = lsLevels(tool, ent, p1.y, pts[2]?.y)
    const rect = (ya: number, yb2: number, color: string) => ({
      color,
      pts: [
        { x: xl, y: ya },
        { x: xr, y: ya },
        { x: xr, y: yb2 },
        { x: xl, y: yb2 }
      ]
    })
    geo.fills.push(rect(ent, tgt, 'var(--color-fg)'))
    geo.fills.push(rect(ent, stp, 'var(--color-orange)'))
    geo.segs.push({ x1: xl, y1: ent, x2: xr, y2: ent, color: 'var(--color-muted)', width: 1 })
    if (priceAt && selected) {
      const xm = (xl + xr) / 2
      const e0 = priceAt(ent)
      const t0 = priceAt(tgt)
      const s0 = priceAt(stp)
      const f2 = (v: number) => group(Math.abs(v))
      const f0 = (v: number) => Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 0 })
      const pc = (v: number) => (e0 !== 0 ? (Math.abs(v - e0) / Math.abs(e0)) * 100 : 0)
      const rr = Math.abs(e0 - s0) > 0 ? Math.abs(t0 - e0) / Math.abs(e0 - s0) : 0
      geo.tips.push({
        x: xm,
        y: tgt < ent ? tgt - 4 : tgt + 4,
        above: tgt < ent,
        lines: [f2(t0 - e0) + ' (' + pc(t0).toFixed(3) + '%) ' + f0((t0 - e0) * 100)],
        fill: 'var(--color-strong)',
        color: 'var(--color-bg)',
        compact: true
      })
      geo.tips.push({
        x: xm,
        y: stp < ent ? stp - 4 : stp + 4,
        above: stp < ent,
        lines: [f2(s0 - e0) + ' (' + pc(s0).toFixed(3) + '%) ' + f0((s0 - e0) * 100)],
        fill: 'var(--color-orange)',
        color: 'var(--color-scrim)',
        compact: true
      })
      geo.tips.push({
        x: xm,
        y: ent,
        above: false,
        mid: true,
        lines: [f2(e0), rr.toFixed(2)],
        fill: 'var(--color-orange)',
        color: 'var(--color-scrim)',
        compact: true
      })
    }
    return geo
  }

  if (tool === 'rect') {
    const xl = Math.min(p0.x, p1.x)
    const xr = Math.max(p0.x, p1.x)
    const yt = Math.min(p0.y, p1.y)
    const yb = Math.max(p0.y, p1.y)
    const L = ext === 'left' || ext === 'both' ? -BIG : xl
    const R = ext === 'right' || ext === 'both' ? w + BIG : xr
    geo.segs.push({ x1: L, y1: yt, x2: R, y2: yt })
    geo.segs.push({ x1: L, y1: yb, x2: R, y2: yb })
    if (L === xl) geo.segs.push({ x1: xl, y1: yt, x2: xl, y2: yb })
    if (R === xr) geo.segs.push({ x1: xr, y1: yt, x2: xr, y2: yb })
    if (style?.middle) {
      const ym = (yt + yb) / 2
      geo.segs.push({
        x1: L,
        y1: ym,
        x2: R,
        y2: ym,
        color: style.middleColor,
        width: style.middleWidth,
        dash: style.middleDash ?? false
      })
    }
    if (style?.fill) {
      geo.fills.push({
        pts: [
          { x: L, y: yt },
          { x: R, y: yt },
          { x: R, y: yb },
          { x: L, y: yb }
        ]
      })
    }
    return geo
  }

  if (tool === 'fib') {
    const levels = (style?.levels ?? defaultLevels('fib')).filter((l) => l.visible)
    const xa = Math.min(p0.x, p1.x)
    const xb = Math.max(p0.x, p1.x)
    const L = ext === 'left' || ext === 'both' ? -BIG : xa
    const R = ext === 'right' || ext === 'both' ? w + BIG : xb
    // diagonal line between the two anchors: own style (default gray, dashed); level lines use the base line style
    geo.segs.push({
      x1: p0.x,
      y1: p0.y,
      x2: p1.x,
      y2: p1.y,
      color: style?.diagColor ?? 'var(--color-muted)',
      width: style?.diagWidth ?? 1,
      dash: style?.diagDash ?? true,
      dot: style?.diagDot ?? false
    })
    const ys = levels.map((lv) => ({ lv, y: p1.y + (p0.y - p1.y) * lv.value }))
    for (const { lv, y } of ys) {
      geo.segs.push({
        x1: L,
        y1: y,
        x2: R,
        y2: y,
        color: lv.color,
        dash: lv.dash,
        dot: lv.dot,
        width: lv.width
      })
      geo.labels.push({
        x: L < 0 ? 4 : xa - 6,
        anchor: L < 0 ? 'start' : 'end',
        y: y + 3,
        text:
          String(lv.value) +
          (priceAt
            ? ' (' +
              priceAt(y).toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2
              }) +
              ')'
            : ''),
        color: lv.color
      })
    }
    if (style?.fill) {
      const sorted = [...ys].sort((a, b) => a.lv.value - b.lv.value)
      for (let i = 0; i + 1 < sorted.length; i++) {
        geo.fills.push({
          color: sorted[i].lv.color,
          pts: [
            { x: L, y: sorted[i].y },
            { x: R, y: sorted[i].y },
            { x: R, y: sorted[i + 1].y },
            { x: L, y: sorted[i + 1].y }
          ]
        })
      }
    }
    return geo
  }

  if (tool === 'channel') {
    if (pts.length < 3) {
      const [a, b] = extendLine(p0, p1, ext, w)
      geo.segs.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y })
      return geo
    }
    const p2 = pts[2]
    // Parallelogram anchored in chart space: the second line is the base line shifted vertically,
    // so pan/zoom/squeeze transform it exactly like a trendline (a pixel-space normal would not).
    const dx = p1.x - p0.x
    const lineY = Math.abs(dx) < 1e-6 ? p0.y : p0.y + ((p1.y - p0.y) * (p2.x - p0.x)) / dx
    const off = p2.y - lineY
    const levels = (style?.levels ?? defaultLevels('channel'))
      .filter((l) => l.visible)
      .sort((a, b) => a.value - b.value)
    const lines = levels.map((lv) => {
      const sh = off * lv.value
      const a = { x: p0.x, y: p0.y + sh }
      const b = { x: p1.x, y: p1.y + sh }
      const [s, e] = extendLine(a, b, ext, w)
      geo.segs.push({
        x1: s.x,
        y1: s.y,
        x2: e.x,
        y2: e.y,
        color: lv.color,
        dash: lv.dash,
        dot: lv.dot,
        width: lv.width
      })
      return { s, e, a, b }
    })
    if (lines.length >= 2) {
      const lo = lines[0]
      const hi = lines[lines.length - 1]
      if (style?.fill) geo.fills.push({ pts: [lo.s, lo.e, hi.e, hi.s] })
    }
    return geo
  }

  return geo
}
