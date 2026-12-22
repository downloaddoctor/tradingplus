import { Bar, visibleWindow, createProjection, ChartType, Viewport, OverlaySpec } from '../scale'
import { decimatePoints, markerRadius, markerStackOffset, DOT_STYLES, BAR_STYLES } from '../scale'
import type { CandleStyle } from '../scale'
import { defaultViewport } from '../viewport'
import { VS, FS, VS_C } from './shaders'
import {
  UP,
  DOWN,
  GRID_DEFAULT,
  VOL_UP,
  VOL_DOWN,
  VOL_PANE_FRAC,
  hexAlpha,
  hexToRgb,
  candleSig
} from './glColors'
import { F32Buf } from './vertexBuf'
import { INST_F, INST_STRIDE, instPrefixHash, fillInst } from './instances'
import type { InstCache, InstProg } from './instances'

export interface WebGLRenderOptions {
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

// Shared scratch writer for plain overlay lines (rebuilt on every pan frame; no per-frame number[] growth)
const OV_BUF = new F32Buf()
const OV_BUF2 = new F32Buf()

interface CachedBatch {
  sig: string
  buf: WebGLBuffer
  count: number
  mode: number
}

export class WebGLRenderer {
  private gl: WebGL2RenderingContext
  private canvas: HTMLCanvasElement
  private program: WebGLProgram
  private vao: WebGLVertexArrayObject
  private vbo: WebGLBuffer
  private width = 0
  private height = 0
  private batches = new Map<string, CachedBatch>()
  private vLines = new F32Buf()
  private vVol = new F32Buf()
  private vTris = new F32Buf()
  private vStrip = new F32Buf()
  private vShade = new F32Buf()
  private instProg: InstProg | null = null
  private inst: InstCache | null = null
  private colsCache: Float32Array | null = null
  private colsKey = ''

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    const gl = canvas.getContext('webgl2', { antialias: true, powerPreference: 'high-performance' })
    if (!gl) throw new Error('WebGL2 unavailable')
    this.gl = gl
    this.program = this.createProgram(VS, FS)
    gl.useProgram(this.program)
    this.vao = gl.createVertexArray()!
    this.vbo = gl.createBuffer()!

    gl.bindVertexArray(this.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 24, 0)
    gl.enableVertexAttribArray(1)
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 24, 8)
    gl.clearColor(0, 0, 0, 1)
    gl.enable(gl.BLEND)
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    this.initInstanced()
    this.resize()
  }

  resize() {
    const dpr = window.devicePixelRatio || 1
    const rect = this.canvas.getBoundingClientRect()
    // whole device pixels: a fractional size (125% / 150% display scaling) makes the shader grid drift off the real pixels and blurs every edge
    this.width = Math.max(1, Math.round(rect.width * dpr))
    this.height = Math.max(1, Math.round(rect.height * dpr))
    this.canvas.width = this.width
    this.canvas.height = this.height
    this.gl.viewport(0, 0, this.width, this.height)
  }

  render(bars: Bar[], viewport?: Viewport, options: WebGLRenderOptions = {}) {
    const { gl } = this
    const [bgR, bgG, bgB] = hexToRgb(options.background ?? '#000000')
    if (options.transparent) gl.clearColor(0, 0, 0, 0)
    else gl.clearColor(bgR, bgG, bgB, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)

    if (bars.length === 0) return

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
    const proj = createProjection(this.width, this.height, vp)
    const ndcX = (t: number) => (proj.x(t) / this.width) * 2 - 1
    const ndcY = (p: number) => 1 - (proj.y(p) / this.height) * 2
    // Pixel-snapped NDC helpers: convert through rounded device-pixel coordinates so 1px
    // lines and candle edges land on whole physical pixels. Without this, fractional
    // geometry (a candle centered at 317.4px) straddles two pixel columns and MSAA blends
    // them into soft/"blurry" edges. Snapping gives crisp candles.
    const snapPx = (px: number) => (Math.round(px) / this.width) * 2 - 1

    const snapY = (p: number) => 1 - (Math.round(proj.y(p)) / this.height) * 2

    const lines = this.vLines.reset()
    const volTris = this.vVol.reset()
    const tris = this.vTris.reset()
    const strip = this.vStrip.reset()

    const pushLine = (
      x1: number,
      y1: number,
      x2: number,
      y2: number,
      color: [number, number, number, number]
    ) => {
      const [r, g, b, a] = color
      lines.v(x1, y1, r, g, b, a)
      lines.v(x2, y2, r, g, b, a)
    }

    const pushTri = (
      out: F32Buf,
      x1: number,
      y1: number,
      x2: number,
      y2: number,
      x3: number,
      y3: number,
      color: [number, number, number, number]
    ) => {
      const [r, g, b, a] = color
      out.v(x1, y1, r, g, b, a)
      out.v(x2, y2, r, g, b, a)
      out.v(x3, y3, r, g, b, a)
    }

    const GRID: [number, number, number, number] = options.gridColor
      ? [...hexToRgb(options.gridColor), 0.8]
      : GRID_DEFAULT
    const hideX = !!options.hideGridX
    const hideY = !!options.hideGridY
    const gx = options.grid?.x ?? []
    const gy = options.grid?.y ?? []

    if (hideY) {
      // horizontal grid lines hidden
    } else if (gy.length === 0) {
      for (let i = 0; i <= 5; i++) {
        const frac = i / 5
        const ndcYVal = 1 - frac * 2
        pushLine(ndcX(vp.left), ndcYVal, ndcX(vp.right), ndcYVal, GRID)
      }
    } else {
      for (const v of gy) {
        const yNdc = ndcY(v)
        pushLine(ndcX(vp.left), yNdc, ndcX(vp.right), yNdc, GRID)
      }
    }

    if (hideX) {
      // vertical grid lines hidden
    } else if (gx.length === 0) {
      for (let i = 0; i <= 5; i++) {
        const frac = i / 5
        const tt = vp.left + frac * (vp.right - vp.left)
        pushLine(ndcX(tt), -1, ndcX(tt), 1, GRID)
      }
    } else {
      for (const t of gx) {
        const xNdc = ndcX(t)
        pushLine(xNdc, -1, xNdc, 1, GRID)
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
    const spacingPx = (this.width * barStep) / Math.max(1e-9, vp.right - vp.left)
    // Whole-pixel body with a 1-2px gap so candles stay crisp at any zoom.
    // Same body rule as the first demo: whole-pixel body, gap 1-2px or more, never hidden.
    const candleWidthPx = Math.max(
      1,
      Math.min(
        240,
        spacingPx < 4
          ? Math.max(1, Math.floor(spacingPx) - 1)
          : Math.round(spacingPx) - (spacingPx < 8 ? 1 : Math.max(2, Math.round(spacingPx * 0.2)))
      )
    )
    const coarse = candleWidthPx <= 1.6

    // Volume pane: independent scale across the bottom of the canvas.
    // Bars are drawn behind price action.
    let maxVol = 0
    if (options.showVolume) {
      for (let idx = start; idx < end; idx++) {
        const v = bars[idx].volume ?? 0
        if (v > maxVol) maxVol = v
      }
    }
    if (options.showVolume && maxVol > 0) {
      const step = coarse ? Math.max(1, Math.floor(visibleCount / 3000)) : 1
      const volWPx = Math.max(1, Math.round(candleWidthPx))
      for (let idx = start; idx < end; idx += step) {
        const b = bars[idx]
        const vol = b.volume ?? 0
        if (vol <= 0) continue
        const xPx = proj.x(b.time)
        const frac = (vol / maxVol) * VOL_PANE_FRAC
        const yTopPx = Math.round(this.height * (1 - frac))
        const yTop = 1 - (yTopPx / this.height) * 2
        const color = b.close >= b.open ? VOL_UP : VOL_DOWN
        const x1 = snapPx(xPx - volWPx / 2)
        const x2 = snapPx(xPx + volWPx / 2)
        pushTri(volTris, x1, yTop, x2, yTop, x1, -1, color)
        pushTri(volTris, x1, -1, x2, yTop, x2, -1, color)
      }
    }

    const drawLineStrip = () => {
      const lineStep = Math.max(1, Math.floor(visibleCount / 4000))
      for (let idx = start; idx < end; idx += lineStep) {
        const b = bars[idx]
        strip.v(ndcX(b.time), ndcY(b.close), UP[0], UP[1], UP[2], UP[3])
      }
      if (lineStep > 1 && end > start) {
        const b = bars[end - 1]
        strip.v(ndcX(b.time), ndcY(b.close), UP[0], UP[1], UP[2], UP[3])
      }
    }

    const drawCandlesStyled = () => {
      const cs = options.candle
      if (!cs) return
      const rgba = (h: string): [number, number, number, number] => {
        const [r, g, bl] = hexToRgb(h)
        return [r, g, bl, hexAlpha(h)]
      }
      const bodyUp = rgba(cs.bodyUp)
      const bodyDown = rgba(cs.bodyDown)
      const wickUp = rgba(cs.wickUp)
      const wickDown = rgba(cs.wickDown)
      const rectPx = (
        px: number,
        py: number,
        pw: number,
        ph: number,
        color: [number, number, number, number]
      ) => {
        const rx1 = snapPx(px)
        const rx2 = snapPx(px + pw)
        const ry1 = 1 - (py / this.height) * 2
        const ry2 = 1 - ((py + ph) / this.height) * 2
        pushTri(tris, rx1, ry1, rx2, ry1, rx1, ry2, color)
        pushTri(tris, rx1, ry2, rx2, ry1, rx2, ry2, color)
      }
      for (let idx = start; idx < end; idx++) {
        const b = bars[idx]
        const isUp = cs.colorByPrev && idx > 0 ? b.close >= bars[idx - 1].close : b.close >= b.open
        const xPx = proj.x(b.time)
        const xc = snapPx(xPx)
        const topPx = Math.round(proj.y(Math.max(b.open, b.close)))
        const bottomPx = Math.round(proj.y(Math.min(b.open, b.close)))
        const bodyPx = Math.max(1, bottomPx - topPx)
        if (cs.wickOn) pushLine(xc, snapY(b.high), xc, snapY(b.low), isUp ? wickUp : wickDown)
        const leftPx = Math.round(xPx - candleWidthPx / 2)
        const wPx = Math.max(1, Math.round(xPx + candleWidthPx / 2) - leftPx)
        if (cs.bodyOn) rectPx(leftPx, topPx, wPx, bodyPx, isUp ? bodyUp : bodyDown)
      }
    }

    // candles too dense for bodies: coloured high-low wicks (path used only without instancing)
    const drawWicks = () => {
      const cs = options.candle
      for (let idx = start; idx < end; idx++) {
        const b = bars[idx]
        const isUp = cs?.colorByPrev && idx > 0 ? b.close >= bars[idx - 1].close : b.close >= b.open
        let color = isUp ? UP : DOWN
        if (cs) {
          const hex = isUp
            ? cs.wickOn
              ? cs.wickUp
              : cs.bodyUp
            : cs.wickOn
              ? cs.wickDown
              : cs.bodyDown
          const [r, g, bl] = hexToRgb(hex)
          color = [r, g, bl, hexAlpha(hex)]
        }
        const xc = snapPx(proj.x(b.time))
        pushLine(xc, snapY(b.high), xc, snapY(b.low), color)
      }
    }

    const drawCandles = () => {
      for (let idx = start; idx < end; idx++) {
        const b = bars[idx]
        const xPx = proj.x(b.time)
        const xc = snapPx(xPx)
        const color = b.close >= b.open ? UP : DOWN
        const topPx = Math.round(proj.y(Math.max(b.open, b.close)))
        const bottomPx = Math.round(proj.y(Math.min(b.open, b.close)))
        const bodyPx = Math.max(1, bottomPx - topPx)
        const topY = 1 - (topPx / this.height) * 2
        const bottomY = 1 - ((topPx + bodyPx) / this.height) * 2
        pushLine(xc, snapY(b.high), xc, snapY(b.low), color)
        const wPx = Math.max(1, Math.round(candleWidthPx))
        const leftPx = Math.round(xPx - wPx / 2)
        const x1 = snapPx(leftPx)
        const x2 = snapPx(leftPx + wPx)
        pushTri(tris, x1, topY, x2, topY, x1, bottomY, color)
        pushTri(tris, x1, bottomY, x2, topY, x2, bottomY, color)
      }
    }
    const drawHollow = () => {
      const pushRectPx = (
        px: number,
        py: number,
        pw: number,
        ph: number,
        color: [number, number, number, number]
      ) => {
        const x1 = snapPx(px)
        const x2 = snapPx(px + pw)
        const y1 = 1 - (py / this.height) * 2
        const y2 = 1 - ((py + ph) / this.height) * 2
        pushTri(tris, x1, y1, x2, y1, x1, y2, color)
        pushTri(tris, x1, y2, x2, y1, x2, y2, color)
      }
      for (let idx = start; idx < end; idx++) {
        const b = bars[idx]
        const xPx = proj.x(b.time)
        const xc = snapPx(xPx)
        const color = b.close >= b.open ? UP : DOWN
        const topPx = Math.round(proj.y(Math.max(b.open, b.close)))
        const bottomPx = Math.round(proj.y(Math.min(b.open, b.close)))
        const bodyPx = Math.max(1, bottomPx - topPx)
        pushLine(xc, snapY(b.high), xc, snapY(b.low), color)
        const wPx = Math.max(1, Math.round(candleWidthPx))
        const leftPx = Math.round(xPx - wPx / 2)
        // Hollow bodies: background-filled interior so the wick is hidden inside the
        // body, then a 1px outline (drawn after the fill in the same tris buffer so
        // it stays visible on top). All rects are pixel-snapped for crisp edges.
        const bgFill: [number, number, number, number] = [bgR, bgG, bgB, 1]
        pushRectPx(leftPx, topPx, wPx, bodyPx, bgFill)
        pushRectPx(leftPx, topPx, wPx, 1, color)
        pushRectPx(leftPx, bottomPx - 1, wPx, 1, color)
        pushRectPx(leftPx, topPx, 1, bodyPx, color)
        pushRectPx(leftPx + wPx - 1, topPx, 1, bodyPx, color)
      }
    }

    const drawBar = () => {
      for (let idx = start; idx < end; idx++) {
        const b = bars[idx]
        const xPx = proj.x(b.time)
        const xc = snapPx(xPx)
        const color = b.close >= b.open ? UP : DOWN
        const wHalfPx = Math.max(1, Math.round(candleWidthPx)) / 2
        const x1 = snapPx(xPx - wHalfPx)
        const x2 = snapPx(xPx + wHalfPx)
        pushLine(xc, snapY(b.high), xc, snapY(b.low), color)
        pushLine(x1, snapY(b.open), xc, snapY(b.open), color)
        pushLine(xc, snapY(b.close), x2, snapY(b.close), color)
      }
    }
    let instanced = false

    if (type === 'line') {
      drawLineStrip()
    } else if (coarse) {
      if (this.instProg) instanced = true
      else drawWicks()
    } else if (type === 'hollow') {
      drawHollow()
    } else if (this.instProg) {
      instanced = true
    } else if (type === 'bar') {
      drawBar()
    } else {
      if (options.candle) drawCandlesStyled()
      else drawCandles()
    }

    // Frame signature: viewport + size + grid + type + last bar fully determine
    // the candles/wicks/volume geometry. Matching signature = skip re-upload.
    const baseSig =
      type +
      '|' +
      this.width +
      'x' +
      this.height +
      '|' +
      vp.left.toFixed(4) +
      ',' +
      vp.right.toFixed(4) +
      ',' +
      vp.top.toFixed(4) +
      ',' +
      vp.bottom.toFixed(4) +
      '|' +
      bars.length +
      '|' +
      (bars.length ? bars[bars.length - 1].time + ':' + bars[bars.length - 1].close : '') +
      '|' +
      (options.background ?? '') +
      '|' +
      candleSig(options.candle) +
      '|' +
      (options.gridColor ?? '') +
      '|' +
      (options.showVolume ? 'V' : '') +
      '|' +
      (hideX ? '1' : '0') +
      (hideY ? '1' : '0') +
      '|' +
      gx.length +
      ',' +
      (gx[0] ?? '') +
      ',' +
      (gx[gx.length - 1] ?? '') +
      ',' +
      gy.length +
      ',' +
      (gy[0] ?? '') +
      ',' +
      (gy[gy.length - 1] ?? '')

    // Script bgcolor/fill bands go first so grid, volume and candles draw over them.
    const shades = options.shades
    if (shades && shades.length > 0) {
      this.drawBatch('shades', baseSig + '|H' + (options.shadesRev ?? 0), gl.TRIANGLES, () => {
        const out = this.vShade.reset()
        const yN = (p: number) =>
          p === Infinity ? 1 : p === -Infinity ? -1 : Math.max(-4, Math.min(4, ndcY(p)))
        for (const s of shades) {
          const q = s.quads
          const n = (q.length / 6) | 0
          if (n === 0) continue
          const [r, g, b] = hexToRgb(s.color)
          const a = s.alpha
          let lo = 0
          let hi = n
          while (lo < hi) {
            const m = (lo + hi) >> 1
            if (q[m * 6 + 1] < vp.left) lo = m + 1
            else hi = m
          }
          for (let i = lo; i < n; i++) {
            const o = i * 6
            if (q[o] > vp.right) break
            const x1 = ndcX(q[o])
            const x2 = ndcX(q[o + 1])
            const yt1 = yN(q[o + 2])
            const yb1 = yN(q[o + 3])
            const yt2 = yN(q[o + 4])
            const yb2 = yN(q[o + 5])
            out.v(x1, yt1, r, g, b, a)
            out.v(x2, yt2, r, g, b, a)
            out.v(x1, yb1, r, g, b, a)
            out.v(x1, yb1, r, g, b, a)
            out.v(x2, yt2, r, g, b, a)
            out.v(x2, yb2, r, g, b, a)
          }
        }
        return out
      })
    } else {
      this.dropBatch('shades')
    }
    if (lines.n) this.drawBatch('lines', baseSig + '|L', gl.LINES, () => lines)
    if (instanced) this.drawInstanced(bars, start, end, vp, candleWidthPx, options, coarse)
    if (volTris.n) this.drawBatch('volume', baseSig + '|V', gl.TRIANGLES, () => volTris)
    if (tris.n) this.drawBatch('tris', baseSig + '|T', gl.TRIANGLES, () => tris)
    if (strip.n) this.drawBatch('strip', baseSig + '|S', gl.LINE_STRIP, () => strip)

    // Indicator overlays: one LINE_STRIP per series, drawn on top of candles.
    if (options.overlays) {
      const liveOverlayKeys = new Set<string>()
      for (const ov of options.overlays) {
        const isDots = DOT_STYLES.has(ov.style)
        const isBars = BAR_STYLES.has(ov.style)
        if (ov.points.length < (isDots || isBars ? 1 : 2)) continue
        const [r, g, b] = hexToRgb(ov.color)
        const al = hexAlpha(ov.color)
        const ovKey =
          'ov:' + (ov.id ?? (ov.points.length ? ov.points.time[0] : 'x')) + ':' + ov.style
        // Strided hash (<= 64 samples + last point): O(1) per frame instead of O(points).
        let ptsHash = 0
        const hashStep = Math.max(1, Math.floor(ov.points.length / 64))
        for (let q = 0; q < ov.points.length; q += hashStep) {
          ptsHash = (ptsHash * 31 + ov.points.value[q] * 1009 + ov.points.time[q]) % 1e12
        }
        const lastI = ov.points.length - 1
        ptsHash = (ptsHash * 31 + ov.points.value[lastI] * 1009 + ov.points.time[lastI]) % 1e12
        liveOverlayKeys.add(ovKey)
        const ovSig =
          baseSig +
          '|' +
          ovKey +
          '|' +
          ov.color +
          '|' +
          (ov.width ?? '') +
          '|' +
          (ov.size ?? '') +
          '|' +
          (ov.autoSize ? 'a' : '') +
          '|' +
          (ov.level ?? '') +
          '|' +
          ptsHash +
          '|' +
          ov.points.length +
          (ov.points.length
            ? ':' + ov.points.time[0] + ':' + ov.points.time[ov.points.length - 1]
            : '')
        // Signature hit: the GPU batch is current, so skip rebuilding the vertices entirely.
        if (this.batches.get(ovKey)?.sig === ovSig) {
          this.drawBatch(
            ovKey,
            ovSig,
            isBars ? gl.LINES : isDots ? gl.TRIANGLES : gl.LINE_STRIP,
            () => []
          )
          continue
        }
        if (!isDots && !isBars && ov.style !== 'stepline') {
          const dp = decimatePoints(ov.points, vp.left, vp.right, this.width)
          const ob = OV_BUF.reset()
          for (let pi = 0; pi < dp.length; pi++) {
            const x = ndcX(dp.time[pi])
            const y = ndcY(dp.value[pi])
            if (!Number.isFinite(x) || !Number.isFinite(y)) continue
            ob.v(x, y, r, g, b, al)
          }
          if (ob.n >= 12) this.drawBatch(ovKey, ovSig, gl.LINE_STRIP, () => ob)
          continue
        }
        const os = OV_BUF.reset()
        const drawPts = ov.points
        let prevY = 0
        for (let pi = 0; pi < drawPts.length; pi++) {
          const x = ndcX(drawPts.time[pi])
          const y = ndcY(drawPts.value[pi])
          if (!Number.isFinite(x) || !Number.isFinite(y)) continue
          if (ov.style === 'stepline' && os.n > 0) os.v(x, prevY, r, g, b, al)
          os.v(x, y, r, g, b, al)
          prevY = y
        }
        if (isBars && os.n >= 6) {
          // histogram/columns: one vertical line per point from the zero baseline
          const y0 = ndcY(0)
          const barsArr = OV_BUF2.reset()
          for (let k = 0; k < os.n; k += 6) {
            const x = os.a[k]
            barsArr.v(x, y0, r, g, b, al)
            barsArr.v(x, os.a[k + 1], r, g, b, al)
          }
          this.drawBatch(ovKey, ovSig, gl.LINES, () => barsArr)
        } else if (isDots && os.n >= 6) {
          // markers as filled polygons in pixel space, converted to NDC
          const fixedRad = Math.max(1.5, (ov.width ?? 1.5) * 1.2)
          let rad: number
          if (typeof ov.size === 'number') rad = markerRadius(ov.size, false, candleWidthPx)
          else if (ov.autoSize) {
            const cw = Math.max(1, Math.min(16, candleWidthPx))
            rad = markerRadius(0, true, cw)
          } else rad = markerRadius(fixedRad, false, candleWidthPx, true)
          const rx = (rad / this.width) * 2
          const ry = (rad / this.height) * 2
          const up = ov.style !== 'arrowdown' && ov.style !== 'triangledown'
          const stackShift =
            (up ? 1 : -1) * (markerStackOffset(ov.style, ov.level ?? 1, rad) / this.height) * 2
          const dots = OV_BUF2.reset()
          const tri = (pA: number[], pB: number[], pC: number[]) => {
            dots.v(pA[0], pA[1], r, g, b, al)
            dots.v(pB[0], pB[1], r, g, b, al)
            dots.v(pC[0], pC[1], r, g, b, al)
          }
          for (let k = 0; k < os.n; k += 6) {
            const x = os.a[k]
            const y = os.a[k + 1] + stackShift
            switch (ov.style) {
              case 'circles': {
                const seg = 14
                for (let s = 0; s < seg; s++) {
                  const a0 = (s / seg) * Math.PI * 2
                  const a1 = ((s + 1) / seg) * Math.PI * 2
                  tri(
                    [x, y],
                    [x + Math.cos(a0) * rx, y + Math.sin(a0) * ry],
                    [x + Math.cos(a1) * rx, y + Math.sin(a1) * ry]
                  )
                }
                break
              }
              case 'triangleup':
                tri([x, y - ry], [x - rx, y + ry], [x + rx, y + ry])
                break
              case 'triangledown':
                tri([x, y + ry], [x - rx, y - ry], [x + rx, y - ry])
                break
              case 'diamond':
                tri([x, y - ry], [x + rx, y], [x, y + ry])
                tri([x, y - ry], [x, y + ry], [x - rx, y])
                break
              case 'arrowup':
                tri([x, y - ry], [x - rx * 0.7, y], [x + rx * 0.7, y])
                tri([x - rx * 0.2, y], [x + rx * 0.2, y], [x - rx * 0.2, y + ry])
                tri([x + rx * 0.2, y], [x + rx * 0.2, y + ry], [x - rx * 0.2, y + ry])
                break
              case 'arrowdown':
                tri([x, y + ry], [x - rx * 0.7, y], [x + rx * 0.7, y])
                tri([x - rx * 0.2, y], [x + rx * 0.2, y], [x - rx * 0.2, y - ry])
                tri([x + rx * 0.2, y], [x + rx * 0.2, y - ry], [x - rx * 0.2, y - ry])
                break
              case 'cross': {
                const tx = rx * 0.35
                const ty = ry * 0.35
                tri([x - rx, y - ty], [x + rx, y - ty], [x + rx, y + ty])
                tri([x - rx, y - ty], [x + rx, y + ty], [x - rx, y + ty])
                tri([x - tx, y - ry], [x + tx, y - ry], [x + tx, y + ry])
                tri([x - tx, y - ry], [x + tx, y + ry], [x - tx, y + ry])
                break
              }
            }
          }
          this.drawBatch(ovKey, ovSig, gl.TRIANGLES, () => dots)
        } else if (os.n >= 12) {
          this.drawBatch(ovKey, ovSig, gl.LINE_STRIP, () => os)
        }
      }
      // Evict overlay batches that vanished this frame.
      for (const k of this.batches.keys()) {
        if (k.startsWith('ov:') && !liveOverlayKeys.has(k)) this.dropBatch(k)
      }
    } else {
      for (const k of this.batches.keys()) {
        if (k.startsWith('ov:')) this.dropBatch(k)
      }
    }
  }

  private initInstanced(): void {
    const { gl } = this
    try {
      const prog = this.createProgram(VS_C, FS)
      const vao = gl.createVertexArray()!
      gl.bindVertexArray(vao)
      for (let i = 0; i < 3; i++) {
        gl.enableVertexAttribArray(i)
        gl.vertexAttribDivisor(i, 1)
      }
      gl.bindVertexArray(this.vao)
      const u = (n: string) => gl.getUniformLocation(prog, n)!
      this.instProg = {
        prog,
        vao,
        uL: u('uL'),
        uSpan: u('uSpan'),
        uView: u('uView'),
        uBot: u('uBot'),
        uPSpan: u('uPSpan'),
        uBodyW: u('uBodyW'),
        uMode: u('uMode'),
        uCol: u('uCol[0]')
      }
      gl.useProgram(this.program)
    } catch {
      // instancing unavailable: the per-frame CPU geometry path stays in use
      this.instProg = null
      gl.bindVertexArray(this.vao)
      gl.useProgram(this.program)
    }
  }

  // Keeps one persistent instance buffer in sync with bars: append/forming-bar changes upload only
  // the touched instances; a changed first bar, shrink or prefix mismatch rebuilds it.
  private syncInstances(bars: Bar[], byPrev: boolean): InstCache {
    const { gl } = this
    const n = bars.length
    const last = bars[n - 1]
    let c = this.inst
    const reuse =
      !!c &&
      c.byPrev === byPrev &&
      n >= c.n &&
      bars[0].time === c.t0 &&
      instPrefixHash(bars, c.n - 1) === c.hash
    if (reuse && c) {
      const changed =
        n !== c.n ||
        last.time !== c.lt ||
        last.open !== c.lo ||
        last.high !== c.lh ||
        last.low !== c.ll ||
        last.close !== c.lc
      if (!changed) return c
      const from = c.n - 1
      let grown = false
      if (n > c.cap) {
        const cap = Math.ceil(n * 1.5)
        const cpu = new Float32Array(cap * INST_F)
        cpu.set(c.cpu.subarray(0, c.n * INST_F))
        c.cpu = cpu
        c.cap = cap
        grown = true
      }
      fillInst(c.cpu, bars, from, n, c.t0, c.pBase, byPrev)
      gl.bindBuffer(gl.ARRAY_BUFFER, c.buf)
      if (grown) gl.bufferData(gl.ARRAY_BUFFER, c.cpu, gl.DYNAMIC_DRAW)
      else
        gl.bufferSubData(
          gl.ARRAY_BUFFER,
          from * INST_STRIDE,
          c.cpu.subarray(from * INST_F, n * INST_F)
        )
      c.n = n
      c.hash = instPrefixHash(bars, n - 1)
      c.lt = last.time
      c.lo = last.open
      c.lh = last.high
      c.ll = last.low
      c.lc = last.close
      return c
    }
    const t0 = bars[0].time
    const pBase = last.close
    const cap = Math.max(1024, Math.ceil(n * 1.25))
    const cpu = new Float32Array(cap * INST_F)
    fillInst(cpu, bars, 0, n, t0, pBase, byPrev)
    const buf = c ? c.buf : gl.createBuffer()!
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, cpu, gl.DYNAMIC_DRAW)
    c = {
      buf,
      cpu,
      cap,
      n,
      t0,
      pBase,
      byPrev,
      hash: instPrefixHash(bars, n - 1),
      lt: last.time,
      lo: last.open,
      lh: last.high,
      ll: last.low,
      lc: last.close
    }
    this.inst = c
    return c
  }

  private drawInstanced(
    bars: Bar[],
    start: number,
    end: number,
    vp: Viewport,
    candleWidthPx: number,
    options: WebGLRenderOptions,
    wicksOnly: boolean
  ): void {
    const { gl } = this
    const p = this.instProg
    if (!p || end <= start) return
    const cs = options.candle
    const c = this.syncInstances(bars, !!cs?.colorByPrev)
    const rgba = (h: string): number[] => {
      const [r, g, b] = hexToRgb(h)
      return [r, g, b, hexAlpha(h)]
    }
    // Colour uniforms are rebuilt only when the style changes, not every frame.
    const colKey = cs
      ? cs.bodyUp + cs.bodyDown + cs.wickUp + cs.wickDown + (wicksOnly && !cs.wickOn ? 'w' : '')
      : ''
    let cols = this.colsCache
    if (!cols || this.colsKey !== colKey) {
      cols = new Float32Array(
        cs
          ? [
              ...rgba(cs.bodyUp),
              ...rgba(cs.bodyDown),
              // with wicks switched off, the dense view still needs a colour: use the body's
              ...rgba(wicksOnly && !cs.wickOn ? cs.bodyUp : cs.wickUp),
              ...rgba(wicksOnly && !cs.wickOn ? cs.bodyDown : cs.wickDown)
            ]
          : [...UP, ...DOWN, ...UP, ...DOWN]
      )
      this.colsCache = cols
      this.colsKey = colKey
    }
    const lRel = vp.left - c.t0
    const lHi = Math.floor(lRel / 65536) * 65536
    gl.useProgram(p.prog)
    gl.bindVertexArray(p.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, c.buf)
    const off = start * INST_STRIDE
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, INST_STRIDE, off)
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, INST_STRIDE, off + 8)
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, INST_STRIDE, off + 24)
    gl.uniform2f(p.uL, lHi, lRel - lHi)
    gl.uniform1f(p.uSpan, vp.right - vp.left || 1)
    gl.uniform2f(p.uView, Math.max(1, this.width), Math.max(1, this.height))
    gl.uniform1f(p.uBot, vp.bottom - c.pBase)
    gl.uniform1f(p.uPSpan, vp.top - vp.bottom || 1)
    gl.uniform1f(p.uBodyW, Math.max(1, candleWidthPx))
    gl.uniform4fv(p.uCol, cols)
    const count = end - start
    if (!cs || cs.wickOn || wicksOnly) {
      gl.uniform1i(p.uMode, 0)
      gl.drawArraysInstanced(gl.LINES, 0, 2, count)
    }
    if (!wicksOnly && (!cs || cs.bodyOn)) {
      gl.uniform1i(p.uMode, 1)
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count)
    }
    gl.bindVertexArray(this.vao)
    gl.useProgram(this.program)
  }

  destroy() {
    const { gl } = this
    for (const k of [...this.batches.keys()]) this.dropBatch(k)
    if (this.inst) gl.deleteBuffer(this.inst.buf)
    if (this.instProg) {
      gl.deleteVertexArray(this.instProg.vao)
      gl.deleteProgram(this.instProg.prog)
    }
    this.inst = null
    this.instProg = null
    gl.deleteBuffer(this.vbo)
    gl.deleteVertexArray(this.vao)
    gl.deleteProgram(this.program)
  }

  private dropBatch(key: string): void {
    const b = this.batches.get(key)
    if (!b) return
    this.gl.deleteBuffer(b.buf)
    this.batches.delete(key)
  }

  // Each batch keeps its own GPU buffer: a signature hit just rebinds and draws (no rebuild, no
  // re-upload) and no CPU-side copy of the vertices is retained, so memory stays low.
  private drawBatch(key: string, sig: string, mode: number, build: () => number[] | F32Buf): void {
    const { gl } = this
    let batch = this.batches.get(key)
    if (!batch || batch.sig !== sig) {
      const data = build()
      // F32Buf batches upload a view of the reused buffer (no copy); plain arrays are copied once.
      const arr = Array.isArray(data) ? new Float32Array(data) : data.a.subarray(0, data.n)
      if (arr.length === 0) {
        this.dropBatch(key)
        return
      }
      if (batch) {
        batch.sig = sig
        batch.count = arr.length / 6
        batch.mode = mode
        gl.bindBuffer(gl.ARRAY_BUFFER, batch.buf)
      } else {
        const buf = gl.createBuffer()!
        batch = { sig, buf, count: arr.length / 6, mode }
        this.batches.set(key, batch)
        gl.bindBuffer(gl.ARRAY_BUFFER, buf)
      }
      gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW)
    } else {
      gl.bindBuffer(gl.ARRAY_BUFFER, batch.buf)
    }
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 24, 0)
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 24, 8)
    gl.drawArrays(batch.mode, 0, batch.count)
  }

  private createProgram(vsSrc: string, fsSrc: string): WebGLProgram {
    const { gl } = this
    const vs = this.compileShader(gl.VERTEX_SHADER, vsSrc)
    const fs = this.compileShader(gl.FRAGMENT_SHADER, fsSrc)
    const program = gl.createProgram()!
    gl.attachShader(program, vs)
    gl.attachShader(program, fs)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) ?? 'Shader link failed')
    }
    return program
  }

  private compileShader(type: number, src: string): WebGLShader {
    const { gl } = this
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, src)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader) ?? 'Shader compile failed')
    }
    return shader
  }
}
