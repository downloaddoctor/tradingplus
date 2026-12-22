import { useCallback } from 'react'
import { createProjection } from '@tradingplus/chart-engine'
import type { Bar, Viewport } from '@tradingplus/chart-engine'
import { cssColor, useScenePaint } from './SceneCanvas'
import { canvasFont } from './uniform'
import type { ScenePainter } from './SceneCanvas'

interface DrawObjectsOverlayProps {
  bars: Bar[]
  viewport: Viewport
  draws: Array<Record<string, unknown>>
  offset: number
}

const num = (v: unknown): number => (typeof v === 'number' ? v : NaN)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

// Pine size.* → font size px for box text / labels (default 10).
const SIZE_FONT: Record<string, number> = {
  'size.tiny': 8,
  'size.small': 10,
  'size.normal': 12,
  'size.large': 14,
  'size.huge': 16,
  'size.auto': 10
}

const fontPx = (v: unknown): number =>
  typeof v === 'string' ? (SIZE_FONT[v] ?? 10) : typeof v === 'number' ? v : 10

const dashOf = (style: unknown): number[] =>
  str(style).includes('dashed') ? [6, 4] : str(style).includes('dotted') ? [2, 3] : []

const alignOf = (halign: string): CanvasTextAlign =>
  halign.includes('left') ? 'left' : halign.includes('right') ? 'right' : 'center'

/** box/line/label/polyline objects: x values are bar indices of the script's data window. */
export function DrawObjectsOverlay({ bars, viewport, draws, offset }: DrawObjectsOverlayProps) {
  const paint = useCallback<ScenePainter>(
    (ctx, width, height) => {
      if (bars.length < 2) return
      const proj = createProjection(width, height, viewport)
      const step = bars[1].time - bars[0].time
      const xAt = (idx: number): number => {
        const i = offset + idx
        if (!Number.isFinite(i)) return NaN
        const b = bars[Math.min(bars.length - 1, Math.max(0, i))]
        if (!b) return NaN
        const extra = i > bars.length - 1 ? (i - (bars.length - 1)) * step : 0
        return proj.x(b.time + extra)
      }
      const text = (s: string, x: number, y: number, size: number, color: string) => {
        ctx.font = canvasFont(400, size)
        ctx.fillStyle = cssColor(ctx, color)
        ctx.fillText(s, x, y)
      }
      const stroke = (color: string, lineWidth: number, dash: number[] = []) => {
        if (color === 'none') return
        ctx.strokeStyle = cssColor(ctx, color)
        ctx.lineWidth = lineWidth
        ctx.setLineDash(dash)
        ctx.stroke()
      }
      const fill = (color: string) => {
        if (color === 'none') return
        ctx.fillStyle = cssColor(ctx, color)
        ctx.fill()
      }
      // Zoomed out (thin candles): skip labels whose chip would overlap an already placed one.
      const visibleCount = Math.max(1, Math.round((viewport.right - viewport.left) / step))
      const dense = (width / visibleCount) * 0.7 < 4
      const placed: { l: number; r: number; t: number; b: number }[] = []

      for (const raw of draws) {
        if (raw.deleted) continue
        // Absent optional args reach the overlay as NaN; treat them as missing so defaults apply.
        const d: Record<string, unknown> = Object.fromEntries(
          Object.entries(raw).map(([k, v]) => [
            k,
            typeof v === 'number' && Number.isNaN(v) ? null : v
          ])
        )
        // xloc.bar_time: x values are chart times (seconds), not bar indices.
        const byTime = d.xloc === 'xloc.bar_time'
        const xa = (v: number): number => (byTime ? proj.x(v / 1000) : xAt(v))
        const color = typeof d.color === 'string' ? d.color : 'var(--color-accent)'
        if (d.kind === 'box') {
          const x1 = xa(num(d.left))
          const x2 = xa(num(d.right))
          const y1 = proj.y(num(d.top))
          const y2 = proj.y(num(d.bottom))
          if ([x1, x2, y1, y2].some(Number.isNaN)) continue
          const left = Math.min(x1, x2)
          const right = Math.max(x1, x2)
          const top = Math.min(y1, y2)
          const bottom = Math.max(y1, y2)
          ctx.beginPath()
          ctx.rect(left, top, Math.max(0.01, right - left), Math.max(0.01, bottom - top))
          fill(str(d.bgcolor) || 'none')
          stroke(
            str(d.border_color) || 'var(--color-accent)',
            num(d.border_width) || 1,
            dashOf(d.border_style)
          )
          const label = str(d.text)
          if (!label) continue
          const size = fontPx(d.text_size)
          const ha = str(d.text_halign)
          const va = str(d.text_valign)
          ctx.textAlign = alignOf(ha)
          const tx = ha.includes('left')
            ? left + 3
            : ha.includes('right')
              ? right - 3
              : (left + right) / 2
          const ty = va.includes('top')
            ? top + size
            : va.includes('bottom')
              ? bottom - 3
              : (top + bottom) / 2 + size * 0.35
          text(label, tx, ty, size, str(d.text_color) || 'var(--color-fg)')
        } else if (d.kind === 'label') {
          const x = xa(num(d.x))
          let idx = Math.min(bars.length - 1, Math.max(0, offset + num(d.x)))
          if (byTime) {
            const tx = num(d.x)
            let lo = 0
            let hi = bars.length - 1
            while (lo < hi) {
              const mid = (lo + hi + 1) >> 1
              if (bars[mid].time * 1000 <= tx) lo = mid
              else hi = mid - 1
            }
            idx = lo
          }
          const bar = bars[idx]
          if (!bar || Number.isNaN(x)) continue
          const yl = str(d.yloc)
          const price = yl.includes('abovebar')
            ? bar.high
            : yl.includes('belowbar')
              ? bar.low
              : num(d.y)
          const size = fontPx(d.size)
          const k = size / 10
          const shift = yl.includes('abovebar') ? -14 * k : yl.includes('belowbar') ? 14 * k : 0
          const y = proj.y(price) + shift
          if (Number.isNaN(y)) continue
          const bg = str(d.color).startsWith('#') ? str(d.color) : 'var(--color-accent)'
          const fg = str(d.textcolor).startsWith('#') ? str(d.textcolor) : 'var(--color-on-accent)'
          const lines = str(d.text).split('\n')
          const maxLen = Math.max(1, ...lines.map((l) => l.length))
          const lh = size * 1.2
          const w = Math.max(14 * k, maxLen * size * 0.7 + 8)
          if (x < -w || x > width + w) continue
          if (dense) {
            const r = { l: x - w / 2, r: x + w / 2, t: y - 8 * k, b: y + 8 * k }
            if (placed.some((p) => r.l < p.r && r.r > p.l && r.t < p.b && r.b > p.t)) continue
            placed.push(r)
          }
          // Faint chips (e.g. color.new(c, 80)) get an alpha floor so the label stays readable.
          const chip =
            bg.length === 9 && parseInt(bg.slice(7), 16) < 64 ? bg.slice(0, 7) + '40' : bg
          const st = str(d.style)
          const leftPtr = st.includes('label_left')
          const rightPtr = st.includes('label_right')
          const sidePtr = leftPtr || rightPtr
          const cx = leftPtr ? x + w / 2 + 5 : rightPtr ? x - w / 2 - 5 : x
          const boxH = 16 * k + (lines.length - 1) * lh
          const top = sidePtr ? y - boxH / 2 : y - 8 * k
          const l = cx - w / 2
          const r = cx + w / 2
          const b = top + boxH
          ctx.beginPath()
          ctx.moveTo(l + 3, top)
          ctx.arcTo(r, top, r, b, 3)
          if (rightPtr) {
            ctx.lineTo(r, y - 5)
            ctx.lineTo(x, y)
            ctx.lineTo(r, y + 5)
          }
          ctx.arcTo(r, b, l, b, 3)
          ctx.arcTo(l, b, l, top, 3)
          if (leftPtr) {
            ctx.lineTo(l, y + 5)
            ctx.lineTo(x, y)
            ctx.lineTo(l, y - 5)
          }
          ctx.arcTo(l, top, r, top, 3)
          ctx.closePath()
          fill(chip)
          const pointer = st.includes('label_down') ? 1 : st.includes('label_up') ? -1 : 0
          if (pointer) {
            ctx.beginPath()
            ctx.moveTo(x - 4, y + 8 * k * pointer)
            ctx.lineTo(x + 4, y + 8 * k * pointer)
            ctx.lineTo(x, y + (8 * k + 5) * pointer)
            ctx.closePath()
            fill(chip)
          }
          ctx.textAlign = 'center'
          lines.forEach((line, li) => text(line, cx, top + 8 * k + size * 0.4 + li * lh, size, fg))
        } else if (d.kind === 'polyline') {
          const points = Array.isArray(d.points) ? (d.points as Array<Record<string, unknown>>) : []
          let count = 0
          ctx.beginPath()
          for (const p of points) {
            if (!p || typeof p !== 'object') continue
            const px = xAt(num(p.x))
            const py = proj.y(num(p.y))
            if (Number.isNaN(px) || Number.isNaN(py)) continue
            ctx.lineTo(px, py)
            count++
          }
          if (count < 2) continue
          if (d.closed === 1 || d.closed === true) {
            ctx.closePath()
            fill(str(d.fill_color) || 'none')
          }
          stroke(str(d.line_color) || color, 1)
        } else if (d.kind === 'line') {
          const x1 = xa(num(d.x1))
          const x2 = xa(num(d.x2))
          const y1 = proj.y(num(d.y1))
          const y2 = proj.y(num(d.y2))
          if ([x1, x2, y1, y2].some(Number.isNaN)) continue
          let ax = x1
          let ay = y1
          let bx = x2
          let by = y2
          const ext = str(d.extend)
          const dx = x2 - x1
          const dy = y2 - y1
          const len = Math.hypot(dx, dy)
          if (len > 0 && ext.includes('extend.')) {
            const k = (width + height + 10000) / len
            if (ext.includes('right') || ext.includes('both')) {
              bx = x2 + dx * k
              by = y2 + dy * k
            }
            if (ext.includes('left') || ext.includes('both')) {
              ax = x1 - dx * k
              ay = y1 - dy * k
            }
          }
          ctx.beginPath()
          ctx.moveTo(ax, ay)
          ctx.lineTo(bx, by)
          stroke(color, num(d.width) || 1, dashOf(d.style))
          const label = str(d.text)
          if (!label) continue
          const ha = str(d.text_halign)
          const va = str(d.text_valign)
          const size = fontPx(d.text_size)
          const t = ha.includes('left') ? 0 : ha.includes('right') ? 1 : 0.5
          const py = y1 + (y2 - y1) * t
          const ty = va.includes('top')
            ? py - 4
            : va.includes('bottom')
              ? py + size + 2
              : py + size * 0.35
          ctx.textAlign = alignOf(ha)
          text(label, x1 + (x2 - x1) * t, ty, size, str(d.text_color) || 'var(--color-fg)')
        }
      }
    },
    [bars, viewport, draws, offset]
  )
  useScenePaint(4, paint)
  return null
}
