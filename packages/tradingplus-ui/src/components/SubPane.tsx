import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { getCrosshair, subscribeCrosshair } from '../chart/crosshairStore'
import { niceStep } from '@tradingplus/chart-engine'
import type { Bar, Viewport } from '@tradingplus/chart-engine'
import { useStore } from '../state/store'
import type { FillUi, PlotSeriesUi, ShapeUi } from '../state/store'
import { SceneRegionEl, ScenePaint, cssColor } from './SceneCanvas'
import { ALPHA, canvasFont } from './uniform'
import { SubPaneLegend } from './SubPaneLegend'
import { paintReplayCut } from './replayCutPaint'
import { useReplayCut } from '../chart/replayCutStore'

function traceShape(ctx: CanvasRenderingContext2D, shape: string, x: number, y: number, r: number) {
  const r8 = r * 0.8
  ctx.beginPath()
  if (shape.includes('up')) {
    ctx.moveTo(x - r, y + r8)
    ctx.lineTo(x + r, y + r8)
    ctx.lineTo(x, y - r)
  } else if (shape.includes('down')) {
    ctx.moveTo(x - r, y - r8)
    ctx.lineTo(x + r, y - r8)
    ctx.lineTo(x, y + r)
  } else if (shape.includes('circle')) ctx.arc(x, y, r, 0, Math.PI * 2)
  else if (shape.includes('diamond')) {
    ctx.moveTo(x, y - r)
    ctx.lineTo(x + r, y)
    ctx.lineTo(x, y + r)
    ctx.lineTo(x - r, y)
  } else ctx.rect(x - r, y - r, r * 2, r * 2)
  ctx.closePath()
}

interface SubPaneProps {
  onViewport?: (vp: Viewport) => void
  bars: Bar[]
  viewport: Viewport
  series: PlotSeriesUi[]
  offset: number
  hlines?: number[]
  fills?: FillUi[]
  bgcolors?: { bar: number; color: string }[]
  barSeconds?: number
  shapes?: ShapeUi[]
  // legend row: indId = script indicator, else the console script titled `title`
  title?: string
  indId?: string
}

const W = 1000
const H = 100

function alphaOf(c: string): number {
  return c.length === 9 ? parseInt(c.slice(7), 16) / 255 : 0.3
}

function formatTick(v: number, step: number): string {
  if (step >= 1) return v.toFixed(0)
  const dec = Math.min(6, Math.max(2, Math.ceil(-Math.log10(step))))
  return v.toFixed(dec)
}

/** First index in [0, n) whose bar is at or after time t (bars are time-sorted). */
function firstAt(bars: Bar[], offset: number, n: number, t: number): number {
  let lo = 0
  let hi = n
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    const bar = bars[offset + mid]
    if (bar && bar.time < t) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** Separate pane for scripts declared with overlay=false; shares the chart's time axis. */
export function SubPane({
  onViewport,
  bars,
  viewport,
  series,
  offset,
  hlines = [],
  fills = [],
  bgcolors = [],
  barSeconds = 60,
  shapes = [],
  title,
  indId
}: SubPaneProps) {
  // Each pane is two regions of the shared scene canvas: its plot and its own price strip.
  const paneId = useId()
  const crossRef = useRef<HTMLDivElement>(null)
  const hRef = useRef<HTMLDivElement>(null)
  const tagRef = useRef<HTMLDivElement>(null)
  const rangeRef = useRef<{ lo: number; hi: number } | null>(null)
  const crossColor = useStore((s) => s.canvasSettings.crosshairColor)
  useEffect(() => {
    const el = hRef.current
    const host = el?.parentElement
    if (!el || !host) return
    const mv = (e: PointerEvent) => {
      const r = host.getBoundingClientRect()
      const tag = tagRef.current
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) {
        el.style.display = 'none'
        if (tag) tag.style.display = 'none'
        return
      }
      const y = e.clientY - r.top
      el.style.display = 'block'
      el.style.transform = 'translateY(' + Math.round(y) + 'px)'
      const range = rangeRef.current
      if (!tag || !range) return
      const span = range.hi - range.lo
      tag.style.display = 'flex'
      tag.style.top = Math.round(y) + 'px'
      tag.textContent = formatTick(range.hi - (y / (r.height || 1)) * span, span / 1000)
    }
    window.addEventListener('pointermove', mv)
    return () => window.removeEventListener('pointermove', mv)
  }, [])
  const [paneH, setPaneH] = useState(144)
  const [yz, setYz] = useState(1)
  const yDrag = useRef<number | null>(null)
  const vpRef = useRef(viewport)
  vpRef.current = viewport
  const cut = useReplayCut()
  const grab = useRef<{ x: number; vp: Viewport } | null>(null)
  const startResize = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    const el = e.currentTarget
    el.setPointerCapture(e.pointerId)
    const y0 = e.clientY
    const h0 = paneH
    const move = (ev: PointerEvent) => setPaneH(Math.min(600, Math.max(60, h0 + (y0 - ev.clientY))))
    const up = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
  }
  useEffect(() => {
    const place = () => {
      const el = crossRef.current
      if (!el) return
      const c = getCrosshair()
      const span = viewport.right - viewport.left || 1
      const f = c ? (c.time - viewport.left) / span : -1
      if (f < 0 || f > 1) {
        el.style.display = 'none'
        return
      }
      el.style.display = 'block'
      el.style.left = f * 100 + '%'
    }
    place()
    return subscribeCrosshair(place)
  }, [viewport])
  const plotName = paneId + 'plot'
  const priceName = paneId + 'price'
  const shapeItems = useMemo(() => {
    const span = viewport.right - viewport.left || 1
    const out: { xPct: number; below: boolean; shape: string; r: number; color: string }[] = []
    shapes.forEach((s) => {
      const bar = bars[offset + s.bar]
      if (!bar || bar.time < viewport.left || bar.time > viewport.right) return
      const r = typeof s.size === 'number' ? Math.min(8, Math.max(3, s.size)) : 5
      out.push({
        xPct: ((bar.time - viewport.left) / span) * 100,
        below: s.loc === 'below' || s.loc === 'abs',
        shape: s.shape,
        r,
        color: s.color
      })
    })
    return out
  }, [bars, viewport, shapes, offset])

  const bgRects = useMemo(() => {
    const span = viewport.right - viewport.left || 1
    const w = (barSeconds / span) * W
    const out: { key: number; x: number; w: number; color: string }[] = []
    for (const b of bgcolors) {
      const bar = bars[offset + b.bar]
      if (!bar) continue
      if (bar.time < viewport.left - barSeconds || bar.time > viewport.right + barSeconds) continue
      out.push({
        key: b.bar,
        x: ((bar.time - barSeconds / 2 - viewport.left) / span) * W,
        w,
        color: b.color
      })
    }
    return out
  }, [bars, viewport, bgcolors, offset, barSeconds])

  const model = useMemo(() => {
    const span = viewport.right - viewport.left || 1
    let min = Infinity
    let max = -Infinity
    let hasBars = false
    for (const s of series) {
      if (s.style === 'histogram' || s.style === 'columns' || s.style === 'area') hasBars = true
      const n = s.values.length
      for (let i = firstAt(bars, offset, n, viewport.left); i < n; i++) {
        const bar = bars[offset + i]
        const v = s.values[i]
        if (bar && bar.time > viewport.right) break
        if (!bar || typeof v !== 'number' || !Number.isFinite(v)) continue
        if (v < min) min = v
        if (v > max) max = v
      }
    }
    if (hasBars) {
      min = Math.min(min, 0)
      max = Math.max(max, 0)
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      rangeRef.current = null
      return {
        items: [],
        zero: null as number | null,
        ticks: [] as { v: number; y: number; label: string }[],
        hl: [] as { y: number; label: string }[],
        fillPaths: [] as { key: string; d: string; color: string; opacity: number }[]
      }
    }
    for (const h of hlines) {
      if (Number.isFinite(h)) {
        min = Math.min(min, h)
        max = Math.max(max, h)
      }
    }
    const pad = (max - min) * 0.08 || 1
    const lo0 = min - pad
    const hi0 = max + pad
    const mid = (lo0 + hi0) / 2
    const half = ((hi0 - lo0) / 2) * yz
    const lo = mid - half
    const hi = mid + half
    rangeRef.current = { lo, hi }
    const X = (t: number) => ((t - viewport.left) / span) * W
    const Y = (v: number) => H - ((v - lo) / (hi - lo)) * H

    const step = niceStep(hi - lo, 3)
    const ticks: { v: number; y: number; label: string }[] = []
    for (let v = Math.ceil(lo / step) * step; v <= hi && ticks.length < 12; v += step) {
      const vv = Math.abs(v) < step * 1e-9 ? 0 : v
      ticks.push({ v: vv, y: Y(vv), label: formatTick(vv, step) })
    }

    const hl = hlines
      .filter((h) => Number.isFinite(h))
      .map((h) => ({ y: Y(h), label: formatTick(h, step) }))

    const fillPaths: { key: string; d: string; color: string; opacity: number }[] = []
    fills.forEach((f, fi) => {
      const sa = series[f.a]
      const sb = series[f.b]
      if (!sa || !sb) return
      const n = Math.min(sa.values.length, sb.values.length)
      let top: string[] = []
      let bottom: string[] = []
      let run = 0
      let rc = f.color
      const flush = () => {
        if (top.length > 1) {
          fillPaths.push({
            key: 'f' + fi + '-' + run++,
            d: 'M' + top.join('L') + 'L' + bottom.reverse().join('L') + 'Z',
            color: rc.slice(0, 7),
            opacity: alphaOf(rc)
          })
        }
        top = []
        bottom = []
      }
      for (let i = firstAt(bars, offset, n, viewport.left - span); i < n; i++) {
        const bar = bars[offset + i]
        const va = sa.values[i]
        const vb = sb.values[i]
        if (
          !bar ||
          !Number.isFinite(va) ||
          !Number.isFinite(vb) ||
          (f.shown && f.shown[i] === false)
        ) {
          flush()
          continue
        }
        if (bar.time > viewport.right + span) break
        if (top.length === 0) rc = f.colors?.[i] ?? f.color
        const x = X(bar.time).toFixed(1)
        top.push(x + ',' + Y(va).toFixed(1))
        bottom.push(x + ',' + Y(vb).toFixed(1))
      }
      flush()
    })

    const items: { key: string; kind: 'line' | 'bars'; d: string; color: string; width: number }[] =
      []
    series.forEach((s, k) => {
      const bars_ = s.style === 'histogram' || s.style === 'columns'
      let d = ''
      let pen = false
      // visible points plus a neighbour on each side, so lines still reach the edges
      const n = s.values.length
      const from = Math.max(0, firstAt(bars, offset, n, viewport.left) - 1)
      const to = Math.min(n, firstAt(bars, offset, n, viewport.right) + 2)
      for (let i = from; i < to; i++) {
        const bar = bars[offset + i]
        const v = s.values[i]
        if (!bar || typeof v !== 'number' || !Number.isFinite(v)) {
          pen = false
          continue
        }
        const x = X(bar.time).toFixed(1)
        if (bars_) d += 'M' + x + ',' + Y(0).toFixed(1) + 'L' + x + ',' + Y(v).toFixed(1)
        else {
          d += (pen ? 'L' : 'M') + x + ',' + Y(v).toFixed(1)
          pen = true
        }
      }
      if (d) {
        items.push({
          key: 'p' + k,
          kind: bars_ ? 'bars' : 'line',
          d,
          color: s.color.slice(0, 7),
          width: bars_ ? 3 : (s.width ?? 1.5)
        })
      }
    })
    return { items, zero: lo < 0 && hi > 0 ? Y(0) : null, ticks, hl, fillPaths }
  }, [bars, viewport, series, offset, hlines, fills, yz])

  const paintPlot = (ctx: CanvasRenderingContext2D, width: number, height: number) => {
    const sx = width / W
    const sy = height / H
    // model coordinates are in a W x H box; scale the path, not the pen, so line widths stay in px
    const scaled = (d: string) => {
      const path = new Path2D()
      path.addPath(new Path2D(d), new DOMMatrix([sx, 0, 0, sy, 0, 0]))
      return path
    }
    const level = (y: number, color: string, dash: number[] = []) => {
      ctx.strokeStyle = cssColor(ctx, color)
      ctx.lineWidth = 1
      ctx.setLineDash(dash)
      ctx.beginPath()
      ctx.moveTo(0, y * sy)
      ctx.lineTo(width, y * sy)
      ctx.stroke()
      ctx.setLineDash([])
    }
    ctx.globalAlpha = ALPHA.wash
    for (const r of bgRects) {
      ctx.fillStyle = r.color.slice(0, 7)
      ctx.fillRect(r.x * sx, 0, r.w * sx, height)
    }
    ctx.globalAlpha = 1
    for (const t of model.ticks) level(t.y, 'var(--color-hover2)')
    if (model.zero !== null) level(model.zero, 'var(--color-border2)')
    for (const p of model.fillPaths) {
      ctx.globalAlpha = p.opacity
      ctx.fillStyle = p.color
      ctx.fill(scaled(p.d))
    }
    ctx.globalAlpha = 1
    for (const h of model.hl) level(h.y, 'var(--color-warn)', [4, 3])
    for (const m of model.items) {
      ctx.strokeStyle = cssColor(ctx, m.color)
      ctx.lineWidth = m.width
      ctx.stroke(scaled(m.d))
    }
    for (const m of shapeItems) {
      traceShape(ctx, m.shape, (m.xPct / 100) * width, m.below ? height - 10 : 10, m.r)
      ctx.fillStyle = cssColor(ctx, m.color)
      ctx.fill()
    }
  }

  const paintCut = (ctx: CanvasRenderingContext2D, width: number, height: number) => {
    if (cut === null) return
    const span = viewport.right - viewport.left || 1
    paintReplayCut(ctx, ((cut - viewport.left) / span) * width, width, height)
  }

  const paintAxis = (ctx: CanvasRenderingContext2D, _width: number, height: number) => {
    ctx.font = canvasFont(400, 11)
    ctx.fillStyle = cssColor(ctx, 'var(--color-fg)')
    ctx.textBaseline = 'middle'
    for (const t of model.ticks) ctx.fillText(t.label, 4, (t.y / H) * height)
  }

  return (
    <div
      className="relative shrink-0 border-t border-border bg-bg"
      style={{ height: paneH }}
      role="img"
      aria-label="Script pane"
      data-subpane=""
    >
      <div
        onPointerDown={startResize}
        title="Drag to resize pane"
        className="absolute inset-x-0 -top-1 z-[var(--z-hud)] h-2 cursor-ns-resize hover:bg-accent/40"
      />
      <SceneRegionEl
        name={plotName}
        className="pointer-events-none absolute inset-y-0 left-0 right-[var(--price-w)]"
      />
      <SceneRegionEl
        name={priceName}
        className="pointer-events-none absolute inset-y-0 right-0 w-[var(--price-w)] border-l border-border bg-bg"
      />
      <div className="pointer-events-none absolute inset-y-0 left-0 right-[var(--price-w)] z-[var(--z-chart-line)]">
        <div
          ref={crossRef}
          aria-hidden="true"
          className="absolute bottom-0 top-0 w-px"
          style={{
            display: 'none',
            backgroundImage: `repeating-linear-gradient(to bottom, ${crossColor} 0 4px, transparent 4px 8px)`
          }}
        />
      </div>
      <SubPaneLegend bars={bars} series={series} offset={offset} indId={indId} title={title} />
      <div
        className="absolute inset-y-0 left-0 right-[var(--price-w)] z-[var(--z-chart-hit)] cursor-crosshair"
        style={{ touchAction: 'none' }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          grab.current = { x: e.clientX, vp: vpRef.current }
          e.currentTarget.style.cursor = 'grabbing'
        }}
        onPointerMove={(e) => {
          const g = grab.current
          if (!g || !onViewport) return
          const w = e.currentTarget.clientWidth || 1
          const span = g.vp.right - g.vp.left || 1
          const dt = ((e.clientX - g.x) / w) * span
          onViewport({ ...g.vp, left: g.vp.left - dt, right: g.vp.right - dt })
        }}
        onPointerUp={(e) => {
          grab.current = null
          e.currentTarget.style.cursor = ''
        }}
        onPointerCancel={() => {
          grab.current = null
        }}
        onWheel={(e) => {
          if (!onViewport) return
          const vp = vpRef.current
          const r = e.currentTarget.getBoundingClientRect()
          const span = vp.right - vp.left || 1
          if (e.shiftKey) {
            const dt = (e.deltaY / 500) * span * 0.1
            onViewport({ ...vp, left: vp.left + dt, right: vp.right + dt })
            return
          }
          const f = Math.exp(e.deltaY * 0.0012)
          const a = vp.left + ((e.clientX - r.left) / (r.width || 1)) * span
          onViewport({ ...vp, left: a - (a - vp.left) * f, right: a + (vp.right - a) * f })
        }}
      />
      <div className="pointer-events-none absolute inset-y-0 left-0 right-[var(--price-w)] z-[var(--z-chart-line)] overflow-hidden">
        <div
          ref={hRef}
          aria-hidden="true"
          className="absolute left-0 right-0 top-0 h-px"
          style={{
            display: 'none',
            backgroundImage: `repeating-linear-gradient(to right, ${crossColor} 0 4px, transparent 4px 8px)`
          }}
        />
      </div>
      <div
        ref={tagRef}
        aria-hidden="true"
        style={{ display: 'none' }}
        className="pointer-events-none absolute right-0 z-[var(--z-hud)] h-[18px] w-[var(--price-w)] -translate-y-1/2 items-center bg-raised pl-[9px] text-[11px] font-semibold text-strong"
      />
      <ScenePaint z={0} paint={paintPlot} region={plotName} />
      <ScenePaint z={1000} paint={paintCut} region={plotName} />
      <ScenePaint z={0} paint={paintAxis} region={priceName} />
      <div
        title="Drag or scroll to scale; double-click to reset"
        className="absolute inset-y-0 right-0 z-[var(--z-overlay)] w-[var(--price-w)] cursor-ns-resize select-none"
        style={{ touchAction: 'none' }}
        onWheel={(e) => setYz((z) => Math.min(20, Math.max(0.05, z * Math.exp(e.deltaY * 0.0012))))}
        onDoubleClick={() => setYz(1)}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          yDrag.current = e.clientY
        }}
        onPointerMove={(e) => {
          if (yDrag.current === null) return
          const dy = e.clientY - yDrag.current
          yDrag.current = e.clientY
          const h = e.currentTarget.clientHeight || 100
          setYz((z) => Math.min(20, Math.max(0.05, z * Math.exp((dy / h) * 2.5))))
        }}
        onPointerUp={() => {
          yDrag.current = null
        }}
        onPointerCancel={() => {
          yDrag.current = null
        }}
      />
    </div>
  )
}
