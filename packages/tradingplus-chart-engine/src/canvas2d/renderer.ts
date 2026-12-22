import { Bar, visibleWindow, createProjection, ChartType, Viewport, OverlaySpec } from '../scale'
import { decimatePoints, markerRadius, markerStackOffset, DOT_STYLES, BAR_STYLES } from '../scale'
import type { CandleStyle } from '../scale'
import { defaultViewport } from '../viewport'

const UP = '#089981'
const LINE = '#2962ff'
const DOWN = '#f23645'
const GRID = '#1a1a1a'
const BG = '#000000'
const VOL_PANE_FRAC = 0.15

export interface Canvas2DRenderOptions {
  candle?: CandleStyle
  type?: ChartType
  grid?: { x: number[]; y: number[] }
  background?: string
  gridColor?: string
  hideGridX?: boolean
  transparent?: boolean
  hideGridY?: boolean
  showVolume?: boolean
  overlays?: OverlaySpec[]
  shades?: import('../scale').ShadeSpec[]
  shadesRev?: number
}

export class Canvas2DRenderer {
  private ctx: CanvasRenderingContext2D
  private width = 0
  private height = 0

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas2D unavailable')
    this.ctx = ctx
    this.resize()
  }

  resize() {
    const dpr = window.devicePixelRatio || 1
    const rect = this.canvas.getBoundingClientRect()
    this.width = rect.width
    this.height = rect.height
    this.canvas.width = rect.width * dpr
    this.canvas.height = rect.height * dpr
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }

  render(bars: Bar[], viewport?: Viewport, options: Canvas2DRenderOptions = {}) {
    const { ctx, width, height } = this
    if (!width || !height || bars.length === 0) return

    const type = options.type ?? 'candles'
    let vp = viewport ?? defaultViewport(bars)
    if (
      !Number.isFinite(vp.left) ||
      !Number.isFinite(vp.right) ||
      !Number.isFinite(vp.top) ||
      !Number.isFinite(vp.bottom)
    ) {
      vp = defaultViewport(bars)
    }
    const proj = createProjection(width, height, vp)
    const X = proj.x
    const Y = proj.y

    if (options.transparent) {
      ctx.clearRect(0, 0, width, height)
    } else {
      ctx.fillStyle = options.background ?? BG
      ctx.fillRect(0, 0, width, height)
    }

    if (options.shades) {
      const yv = (p: number) => (p === Infinity ? 0 : p === -Infinity ? height : Y(p))
      for (const s of options.shades) {
        const q = s.quads
        const n = (q.length / 6) | 0
        let lo = 0
        let hi = n
        while (lo < hi) {
          const m = (lo + hi) >> 1
          if (q[m * 6 + 1] < vp.left) lo = m + 1
          else hi = m
        }
        ctx.globalAlpha = s.alpha
        ctx.fillStyle = s.color
        for (let i = lo; i < n; i++) {
          const o = i * 6
          if (q[o] > vp.right) break
          ctx.beginPath()
          ctx.moveTo(X(q[o]), yv(q[o + 2]))
          ctx.lineTo(X(q[o + 1]), yv(q[o + 4]))
          ctx.lineTo(X(q[o + 1]), yv(q[o + 5]))
          ctx.lineTo(X(q[o]), yv(q[o + 3]))
          ctx.closePath()
          ctx.fill()
        }
      }
      ctx.globalAlpha = 1
    }

    ctx.strokeStyle = options.gridColor ?? GRID
    ctx.lineWidth = 1

    const gx = options.grid?.x ?? []
    const gy = options.grid?.y ?? []

    if (options.hideGridY) {
      // horizontal grid lines hidden
    } else if (gy.length === 0) {
      for (let i = 0; i <= 5; i++) {
        const frac = i / 5
        const axisValue = vp.bottom + frac * (vp.top - vp.bottom)
        const price = axisValue
        const y = Y(price)
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(width, y)
        ctx.stroke()
      }
    } else {
      for (const v of gy) {
        const y = Y(v)
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(width, y)
        ctx.stroke()
      }
    }

    if (options.hideGridX) {
      // vertical grid lines hidden
    } else if (gx.length === 0) {
      for (let i = 0; i <= 5; i++) {
        const frac = i / 5
        const tt = vp.left + frac * (vp.right - vp.left)
        const x = X(tt)
        ctx.beginPath()
        ctx.moveTo(x, 0)
        ctx.lineTo(x, height)
        ctx.stroke()
      }
    } else {
      for (const t of gx) {
        const x = X(t)
        ctx.beginPath()
        ctx.moveTo(x, 0)
        ctx.lineTo(x, height)
        ctx.stroke()
      }
    }

    const { start, end } = visibleWindow(bars, vp.left, vp.right)
    const visibleCount = Math.max(1, end - start)
    // Candle body: ~75% of bar spacing, so zooming in gives wide candles.
    const barStep =
      end - start > 1
        ? bars[start + 1].time - bars[start].time
        : bars.length > 1
          ? bars[1].time - bars[0].time
          : 60
    const spacingPx = (width * barStep) / Math.max(1e-9, vp.right - vp.left)
    // Whole-pixel body with a 1-2px gap so candles stay crisp at any zoom.
    // Same body rule as the first demo: whole-pixel body, gap 1-2px or more, never hidden.
    const candleWidth = Math.max(
      1,
      Math.min(
        240,
        spacingPx < 4
          ? Math.max(1, Math.floor(spacingPx) - 1)
          : Math.round(spacingPx) - (spacingPx < 8 ? 1 : Math.max(2, Math.round(spacingPx * 0.2)))
      )
    )
    const coarse = candleWidth <= 1.6

    // Volume pane: independent scale fixed to the bottom of the canvas.
    let maxVol = 0
    for (let idx = start; idx < end; idx++) {
      const v = bars[idx].volume ?? 0
      if (v > maxVol) maxVol = v
    }
    if (options.showVolume && maxVol > 0) {
      const step = coarse ? Math.max(1, Math.ceil(visibleCount / 3000)) : 1
      for (let idx = start; idx < end; idx += step) {
        const b = bars[idx]
        const vol = b.volume ?? 0
        if (vol <= 0) continue
        const xc = X(b.time)
        const barH = (vol / maxVol) * height * VOL_PANE_FRAC
        ctx.fillStyle = b.close >= b.open ? UP : DOWN
        ctx.globalAlpha = 0.55
        ctx.fillRect(xc - candleWidth / 2, height - barH, candleWidth, barH)
        ctx.globalAlpha = 1
      }
    }

    const drawLineStrip = () => {
      const step = Math.max(1, Math.ceil(visibleCount / 4000))
      ctx.strokeStyle = LINE
      ctx.lineJoin = 'round'
      ctx.beginPath()
      for (let idx = start; idx < end; idx += step) {
        const b = bars[idx]
        const x = X(b.time)
        const y = Y(b.close)
        if (idx === start) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.stroke()
    }

    // candles too dense for bodies: one coloured high-low wick per pixel column
    const drawWicks = () => {
      const cs = options.candle
      const up = cs ? (cs.wickOn ? cs.wickUp : cs.bodyUp) : UP
      const down = cs ? (cs.wickOn ? cs.wickDown : cs.bodyDown) : DOWN
      let idx = start
      while (idx < end) {
        const x = Math.round(X(bars[idx].time))
        const first = idx
        let high = bars[idx].high
        let low = bars[idx].low
        for (idx++; idx < end && Math.round(X(bars[idx].time)) === x; idx++) {
          high = Math.max(high, bars[idx].high)
          low = Math.min(low, bars[idx].low)
        }
        const base = cs?.colorByPrev && first > 0 ? bars[first - 1].close : bars[first].open
        ctx.strokeStyle = bars[idx - 1].close >= base ? up : down
        ctx.beginPath()
        ctx.moveTo(x + 0.5, Y(high))
        ctx.lineTo(x + 0.5, Y(low))
        ctx.stroke()
      }
    }

    const drawCandlesStyled = () => {
      const cs = options.candle
      if (!cs) return
      for (let idx = start; idx < end; idx++) {
        const b = bars[idx]
        const xc = X(b.time)
        const isUp = cs.colorByPrev && idx > 0 ? b.close >= bars[idx - 1].close : b.close >= b.open
        if (cs.wickOn) {
          ctx.strokeStyle = isUp ? cs.wickUp : cs.wickDown
          ctx.beginPath()
          ctx.moveTo(Math.round(xc) + 0.5, Y(b.high))
          ctx.lineTo(Math.round(xc) + 0.5, Y(b.low))
          ctx.stroke()
        }
        const top = Y(Math.max(b.open, b.close))
        const bottom = Y(Math.min(b.open, b.close))
        const h = Math.max(1, bottom - top)
        if (cs.bodyOn && !coarse) {
          ctx.fillStyle = isUp ? cs.bodyUp : cs.bodyDown
          const l = Math.round(xc - candleWidth / 2)
          ctx.fillRect(l, top, Math.max(1, Math.round(xc + candleWidth / 2) - l), h)
        }
      }
    }

    const drawCandles = () => {
      for (let idx = start; idx < end; idx++) {
        const b = bars[idx]
        const xc = X(b.time)
        const color = b.close >= b.open ? UP : DOWN
        ctx.strokeStyle = color
        ctx.beginPath()
        ctx.moveTo(Math.round(xc) + 0.5, Y(b.high))
        ctx.lineTo(Math.round(xc) + 0.5, Y(b.low))
        ctx.stroke()
        ctx.fillStyle = color
        const top = Y(Math.max(b.open, b.close))
        const bottom = Y(Math.min(b.open, b.close))
        const l = Math.round(xc - candleWidth / 2)
        ctx.fillRect(
          l,
          top,
          Math.max(1, Math.round(xc + candleWidth / 2) - l),
          Math.max(1, bottom - top)
        )
      }
    }

    const drawHollow = () => {
      for (let idx = start; idx < end; idx++) {
        const b = bars[idx]
        const xc = X(b.time)
        const color = b.close >= b.open ? UP : DOWN
        const top = Y(Math.max(b.open, b.close))
        const bottom = Y(Math.min(b.open, b.close))
        const h = Math.max(1, bottom - top)
        ctx.strokeStyle = color
        ctx.beginPath()
        ctx.moveTo(xc, Y(b.high))
        ctx.lineTo(xc, Y(b.low))
        ctx.stroke()
        ctx.fillStyle = options.background ?? BG
        ctx.fillRect(xc - candleWidth / 2, top, candleWidth, h)
        ctx.strokeRect(xc - candleWidth / 2, top, candleWidth, h)
      }
    }

    const drawBar = () => {
      for (let idx = start; idx < end; idx++) {
        const b = bars[idx]
        const xc = X(b.time)
        const color = b.close >= b.open ? UP : DOWN
        ctx.strokeStyle = color
        ctx.beginPath()
        ctx.moveTo(xc, Y(b.high))
        ctx.lineTo(xc, Y(b.low))
        ctx.stroke()
        ctx.beginPath()
        ctx.moveTo(xc - candleWidth / 2, Y(b.open))
        ctx.lineTo(xc, Y(b.open))
        ctx.stroke()
        ctx.beginPath()
        ctx.moveTo(xc, Y(b.close))
        ctx.lineTo(xc + candleWidth / 2, Y(b.close))
        ctx.stroke()
      }
    }

    if (type === 'line') {
      drawLineStrip()
    } else if (coarse) {
      drawWicks()
    } else if (type === 'hollow') {
      drawHollow()
    } else if (type === 'bar') {
      drawBar()
    } else {
      if (options.candle) drawCandlesStyled()
      else drawCandles()
    }

    // Indicator overlays: polylines projected through the same price axis.
    if (options.overlays) {
      for (const ov of options.overlays) {
        if (ov.points.length === 0) continue
        if (DOT_STYLES.has(ov.style)) {
          ctx.fillStyle = ov.color
          const fixedRad = Math.max(1.5, (ov.width ?? 1.5) * 1.2)
          // Only explicit size=size.auto adapts to zoom (inversely to candle width,
          // clamped so markers stay visible but never overwhelm). Numeric sizes win
          // as-is; an unspecified size uses the fixed line-width-derived radius.
          let rad: number
          if (typeof ov.size === 'number') rad = markerRadius(ov.size, false, candleWidth)
          else if (ov.autoSize) {
            const cw = Math.max(1, Math.min(16, candleWidth))
            rad = markerRadius(0, true, cw)
          } else rad = markerRadius(fixedRad, false, candleWidth, true)
          // Up-markers stack above, down-markers below (screen y grows downward).
          const up = ov.style !== 'arrowdown' && ov.style !== 'triangledown'
          const stackShift = (up ? -1 : 1) * markerStackOffset(ov.style, ov.level ?? 1, rad)
          for (let pi = 0; pi < ov.points.length; pi++) {
            const x = X(ov.points.time[pi])
            const y = Y(ov.points.value[pi]) + stackShift
            if (!Number.isFinite(x) || !Number.isFinite(y)) continue
            ctx.beginPath()
            switch (ov.style) {
              case 'circles':
                ctx.arc(x, y, rad, 0, Math.PI * 2)
                break
              case 'cross': {
                const t = Math.max(0.5, rad * 0.28)
                ctx.rect(x - rad, y - t, rad * 2, t * 2)
                ctx.rect(x - t, y - rad, t * 2, rad * 2)
                break
              }
              case 'triangleup':
                ctx.moveTo(x, y - rad)
                ctx.lineTo(x - rad, y + rad)
                ctx.lineTo(x + rad, y + rad)
                ctx.closePath()
                break
              case 'triangledown':
                ctx.moveTo(x, y + rad)
                ctx.lineTo(x - rad, y - rad)
                ctx.lineTo(x + rad, y - rad)
                ctx.closePath()
                break
              case 'diamond':
                ctx.moveTo(x, y - rad)
                ctx.lineTo(x + rad, y)
                ctx.lineTo(x, y + rad)
                ctx.lineTo(x - rad, y)
                ctx.closePath()
                break
              case 'arrowup':
                ctx.moveTo(x, y - rad)
                ctx.lineTo(x - rad * 0.7, y)
                ctx.lineTo(x + rad * 0.7, y)
                ctx.closePath()
                ctx.fill()
                ctx.fillRect(x - rad * 0.2, y, rad * 0.4, rad)
                continue
              case 'arrowdown':
                ctx.moveTo(x, y + rad)
                ctx.lineTo(x - rad * 0.7, y)
                ctx.lineTo(x + rad * 0.7, y)
                ctx.closePath()
                ctx.fill()
                ctx.fillRect(x - rad * 0.2, y - rad, rad * 0.4, rad)
                continue
            }
            ctx.fill()
          }
          continue
        }
        if (ov.style === 'area' || ov.style === 'areabr') {
          const base = Y(0)
          ctx.fillStyle = ov.color.length === 7 ? ov.color + '33' : ov.color
          ctx.beginPath()
          let first: number | undefined
          let lastX = 0
          for (let pi = 0; pi < ov.points.length; pi++) {
            const x = X(ov.points.time[pi])
            const y = Y(ov.points.value[pi])
            if (!Number.isFinite(x) || !Number.isFinite(y)) continue
            if (first === undefined) {
              first = x
              ctx.moveTo(x, base)
            }
            ctx.lineTo(x, y)
            lastX = x
          }
          if (first !== undefined) {
            ctx.lineTo(lastX, base)
            ctx.closePath()
            ctx.fill()
          }
        }
        if (BAR_STYLES.has(ov.style)) {
          ctx.fillStyle = ov.color
          const base = Y(0)
          const bw = Math.max(
            1,
            (X(bars.length > 1 ? bars[1].time : 60) - X(bars.length > 1 ? bars[0].time : 0)) * 0.7
          )
          for (let pi = 0; pi < ov.points.length; pi++) {
            const x = X(ov.points.time[pi])
            const y = Y(ov.points.value[pi])
            if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(base)) continue
            ctx.fillRect(x - bw / 2, Math.min(y, base), bw, Math.abs(base - y))
          }
          continue
        }
        ctx.strokeStyle = ov.color
        ctx.lineWidth = ov.width ?? 1.5
        ctx.setLineDash(ov.dashed ? [4, 3] : [])
        ctx.beginPath()
        let started = false
        let lastY = 0
        const linePts =
          ov.style === 'stepline' ? ov.points : decimatePoints(ov.points, vp.left, vp.right, width)
        for (let pi = 0; pi < linePts.length; pi++) {
          const x = X(linePts.time[pi])
          const y = Y(linePts.value[pi])
          if (!Number.isFinite(x) || !Number.isFinite(y)) continue
          if (!started) {
            ctx.moveTo(x, y)
            started = true
          } else {
            if (ov.style === 'stepline') ctx.lineTo(x, lastY)
            ctx.lineTo(x, y)
          }
          lastY = y
        }
        ctx.stroke()
        ctx.setLineDash([])
      }
    }
  }

  destroy() {}
}
