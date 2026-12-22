import { useMemo, useRef } from 'react'
import type { RefObject } from 'react'
import { axisTicks, formatPrice, niceStep } from '@tradingplus/chart-engine'
import type { Bar, Viewport } from '@tradingplus/chart-engine'
import type { CanvasSettings } from '../state/types'
import { profEnd, profStart } from '../dev/prof'
import { currentFontStack } from '../state/themeValues'

// One shared 2D context for price-axis text measurement (created lazily).
let priceMeasureCtx: CanvasRenderingContext2D | null = null
// Widths of price labels for the current font; cleared when the font changes and capped so it cannot grow without bound.
const priceWidths = new Map<string, number>()
let priceFont = ''
const PRICE_WIDTHS_MAX = 512

interface Deps {
  viewport: Viewport | null
  displayBars: Bar[]
  timeframe: number
  canvasSettings: CanvasSettings
  chartAreaRef: RefObject<HTMLDivElement | null>
}

// Axis geometry derived from the viewport: time ticks (xTicks, gridX), price grid (gridY) and the price axis width
// fitted to its widest label. timeAxisRef must be attached to the time axis element (its width drives tick density).
export function useAxisTicks(d: Deps) {
  const { viewport, displayBars, timeframe, canvasSettings, chartAreaRef } = d
  const barSec =
    timeframe ||
    (displayBars.length > 1
      ? displayBars[displayBars.length - 1].time - displayBars[displayBars.length - 2].time
      : 60)

  const timeAxisRef = useRef<HTMLDivElement>(null)
  const measureRef = useRef<{
    ctx: CanvasRenderingContext2D | null
    key: string
    widths: Map<string, number>
  } | null>(null)
  profStart('xTicks')
  const xTicks = useMemo(() => {
    const vp = viewport
    if (!vp) return []
    profStart('xT:style')
    const axis = timeAxisRef.current
    const w = axis?.clientWidth || (chartAreaRef.current?.clientWidth || window.innerWidth) - 80
    const family = currentFontStack()
    const size = canvasSettings.textSize
    const m = (measureRef.current ??= {
      ctx: document.createElement('canvas').getContext('2d'),
      key: '',
      widths: new Map()
    })
    profEnd('xT:style')
    const key = `${size}|${family}`
    if (m.key !== key) {
      m.key = key
      m.widths.clear()
    }
    return axisTicks(displayBars, vp.left, vp.right, w, barSec, (label, major) => {
      if (!m.ctx) return label.length * size * 0.6
      const ck = (major ? 'b' : 'n') + label
      let width = m.widths.get(ck)
      if (width === undefined) {
        m.ctx.font = `${major ? 600 : 400} ${size}px ${family}`
        width = m.ctx.measureText(label).width
        m.widths.set(ck, width)
      }
      return width
    })
  }, [viewport?.left, viewport?.right, displayBars, barSec, canvasSettings])
  profEnd('xTicks')
  const gridX = useMemo(() => xTicks.map((k) => k.t), [xTicks])

  const gridY = useMemo(() => {
    const vp = viewport
    if (!vp) return []
    const h = chartAreaRef.current?.clientHeight || window.innerHeight
    const step = niceStep(vp.top - vp.bottom, Math.max(4, Math.min(16, Math.floor(h / 40))))
    const out: number[] = []
    if (!Number.isFinite(step) || step <= 0) return out
    const first = Math.ceil(vp.bottom / step)
    for (let n = 0; n < 200 && (first + n) * step <= vp.top; n++) out.push((first + n) * step)
    return out
  }, [viewport])

  // Price axis width fits its widest label (grid ticks + last price) instead of a fixed 80px.
  profStart('priceAxisW')
  const priceAxisW = useMemo(() => {
    const labels = gridY.map((v) => formatPrice(v))
    const last = displayBars[displayBars.length - 1]
    if (last) labels.push(formatPrice(last.close))
    // Measure real text width (digits and separators differ), then add padding on both sides.
    // Reuse one shared context — creating one per pan/zoom is pure GC churn.
    const ctx = (priceMeasureCtx ??= document.createElement('canvas').getContext('2d'))
    if (!ctx) return 80
    const font = canvasSettings.textSize + 'px ' + currentFontStack()
    if (priceFont !== font) {
      priceFont = font
      priceWidths.clear()
    }
    ctx.font = font
    let widest = 0
    for (const s of labels) {
      let w = priceWidths.get(s)
      if (w === undefined) {
        w = ctx.measureText(s).width
        if (priceWidths.size >= PRICE_WIDTHS_MAX) priceWidths.clear()
        priceWidths.set(s, w)
      }
      widest = Math.max(widest, w)
    }
    return Math.max(44, Math.ceil(widest) + 18)
  }, [gridY, displayBars, canvasSettings.textSize, canvasSettings.precision])
  profEnd('priceAxisW')

  return { barSec, timeAxisRef, xTicks, gridX, gridY, priceAxisW }
}
