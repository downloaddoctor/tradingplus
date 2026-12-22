import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useStore } from '../state/store'
import type { CanvasSettings } from '../state/store'
import { ChartRenderer, panViewport, zoomViewport } from '@tradingplus/chart-engine'
import type { Bar, ChartType, OverlaySpec, Viewport } from '@tradingplus/chart-engine'
import { ShadeContext, createShadeStore } from './shades'
import { useCrosshairTracking } from './useCrosshairTracking'
import { useChartPointer } from './useChartPointer'
import { useChartBench } from './useChartBench'

interface ChartCanvasProps {
  bars: Bar[]
  viewport: Viewport
  onViewport: (vp: Viewport, opts?: { priceShift?: number }) => void
  chartType: ChartType
  interactive: boolean
  gridX: number[]
  gridY: number[]
  onCrosshair: (info: { time: number; price: number } | null) => void
  panStepSeconds: number
  /** painters registered on a scene canvas below the candles (bgcolor, fills) */
  under?: ReactNode
  overlays: OverlaySpec[]
  settings: CanvasSettings
}

export function ChartCanvas({
  bars,
  viewport,
  onViewport,
  chartType,
  interactive,
  gridX,
  gridY,
  onCrosshair,
  panStepSeconds,
  under,
  overlays,
  settings
}: ChartCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const rendererRef = useRef<ChartRenderer | null>(null)
  const vpRef = useRef(viewport)
  const barsRef = useRef(bars)
  // Volume pane is drawn only while a (visible) Volume indicator is on the chart.
  const showVolume = useStore((s) => s.indicators.some((i) => i.type === 'volume' && !i.hidden))
  const optionsRef = useRef({ chartType, gridX, gridY, overlays, settings, showVolume })
  const sizeCache = useRef({ width: 0, height: 0 })
  // Crosshair lines are two divs moved by transform from refs: a mouse move renders no React and paints no canvas.
  const crossVRef = useRef<HTMLDivElement>(null)
  const crossHRef = useRef<HTMLDivElement>(null)
  // bgcolor and fill bands registered by the 'under' children; the WebGL pass draws them behind the candles
  const [shades] = useState(() =>
    createShadeStore(() => {
      dirtyRef.current = true
    })
  )
  // Keep mutable snapshots of the latest props so the render path can read
  // them without ever going through React's effect lifecycle.
  vpRef.current = viewport
  barsRef.current = bars
  optionsRef.current = { chartType, gridX, gridY, overlays, settings, showVolume }

  const lastPtrRef = useRef<{ x: number; y: number } | null>(null)
  const rerunRef = useRef<() => void>(() => {})
  // phone crosshair: where it is pinned, and the finger gesture that is moving or dismissing it
  const pinRef = useRef<{ x: number; y: number } | null>(null)
  const hideRef = useRef<() => void>(() => {})
  // Pointer gestures live in useChartPointer.ts
  const {
    panRafRef,
    marqueeOn,
    marqueeElRef,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp
  } = useChartPointer({
    interactive,
    onViewport,
    vpRef,
    lastPtrRef,
    rerunRef,
    pinRef,
    hideRef
  })

  // Dirty flag + persistent rAF watcher: paints only when something actually changed.
  // Every prop mutation (bars, viewport, overlays, settings) flips the flag; the
  // watcher consumes it at most once per frame.
  const dirtyRef = useRef(true)
  const benchRef = useRef({ sum: 0, n: 0, max: 0 })
  const redrawNow = useCallback(() => {
    const r = rendererRef.current
    if (!r) return

    const rect = canvasRef.current?.getBoundingClientRect()
    if (!rect || rect.width < 1 || rect.height < 1) return

    // Only touch the drawing buffer when its size actually changed.
    const dpr = window.devicePixelRatio || 1
    const w = Math.round(rect.width * dpr)
    const h = Math.round(rect.height * dpr)
    if (sizeCache.current.width !== w || sizeCache.current.height !== h) {
      sizeCache.current = { width: w, height: h }
      r.resize()
    }

    const opts = optionsRef.current
    const rt0 = performance.now()
    r.render(barsRef.current, vpRef.current, {
      type: opts.chartType,
      grid: { x: opts.gridX, y: opts.gridY },
      background: opts.settings.background,
      transparent: true,
      gridColor: opts.settings.gridColor,
      hideGridX: !opts.settings.showGridX,
      hideGridY: !opts.settings.showGridY,
      showVolume: opts.showVolume,
      candle: {
        colorByPrev: opts.settings.colorByPrev,
        bodyOn: opts.settings.bodyOn,
        bodyUp: opts.settings.bodyUp,
        bodyDown: opts.settings.bodyDown,
        wickOn: opts.settings.wickOn,
        wickUp: opts.settings.wickUp,
        wickDown: opts.settings.wickDown
      },
      overlays: opts.overlays,
      shades: shades.flat,
      shadesRev: shades.rev
    })
    const rdt = performance.now() - rt0
    const bm = benchRef.current
    bm.sum += rdt
    bm.n++
    if (rdt > bm.max) bm.max = rdt
    dirtyRef.current = false
  }, [shades])
  const schedule = useCallback(() => {
    dirtyRef.current = true
  }, [])
  // Persistent rAF watcher: consumes the dirty flag at most once per frame. Unlike a
  // one-shot rAF scheduled from an effect, it cannot miss an invalidation that races
  // React's effect cleanup, so the canvas always catches up within a frame of the
  // first change (pan/zoom/range/resize). Idle frames skip the draw entirely.
  useEffect(() => {
    let rafId = 0
    const loop = () => {
      if (dirtyRef.current) redrawNow()
      rafId = requestAnimationFrame(loop)
    }
    rafId = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(rafId)
  }, [redrawNow])
  // Public immediate redraw used by snapshot handler (needs synchronous paint before toDataURL).
  const redraw = useCallback(() => {
    redrawNow()
  }, [redrawNow])

  // Benchmark (?bench=1) lives in useChartBench.ts
  useChartBench({ vpRef, barsRef, rendererRef, benchRef, onViewport })

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const renderer = new ChartRenderer(canvas)
    rendererRef.current = renderer
    canvas.dataset.renderer = renderer.backend
    redraw()

    // Wheel input is accumulated per animation frame. Zoom applies it all at once (no inertia);
    // Shift+wheel pan eases out (25% of what is left per frame).
    let wheelRaf = 0
    let zoomLeft = 0
    let zoomAnchor = 0
    let panLeft = 0
    const wheelTick = () => {
      wheelRaf = 0
      const vp = vpRef.current
      if (!vp) {
        zoomLeft = 0
        panLeft = 0
        return
      }
      let next = vp
      const span = vp.right - vp.left || 1
      if (Math.abs(panLeft) > span * 1e-6) {
        const part = Math.abs(panLeft) < span * 2e-4 ? panLeft : panLeft * 0.25
        panLeft -= part
        next = panViewport(next, part)
      } else {
        panLeft = 0
      }
      if (zoomLeft !== 0) {
        const anchor = next.left + zoomAnchor * (next.right - next.left)
        next = zoomViewport(next, anchor, Math.exp(zoomLeft))
        zoomLeft = 0
      }
      if (next !== vp) onViewport({ ...next, top: vp.top, bottom: vp.bottom })
      if (panLeft !== 0) wheelRaf = requestAnimationFrame(wheelTick)
    }
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const vp = vpRef.current
      if (!vp) return
      const rect = canvas.getBoundingClientRect()
      window.dispatchEvent(new Event('tradingplus:cancel-glide'))
      if (e.shiftKey) {
        // Shift+wheel = horizontal pan. Distance per
        // wheel notch follows the Pan step selector, tripled while Shift is
        // held; positive deltaY scrolls toward newer bars.
        const steps = Math.max(1, Math.abs(e.deltaY) / 100)
        const dir = e.deltaY > 0 ? 1 : -1
        panLeft += dir * steps * panStepSeconds * 3
        if (!wheelRaf) wheelRaf = requestAnimationFrame(wheelTick)
        return
      }
      const px = e.clientX - rect.left
      zoomAnchor = px / rect.width
      zoomLeft +=
        Math.max(
          -300,
          Math.min(300, e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1))
        ) * (e.ctrlKey ? 0.002 : 0.0005)
      if (!wheelRaf) wheelRaf = requestAnimationFrame(wheelTick)
    }
    canvas.addEventListener('wheel', onWheel, { passive: false })

    // Candles plus the script and drawing layers; the crosshair layer inside this component is left out.
    const composite = (): string => {
      redraw()
      const out = document.createElement('canvas')
      out.width = canvas.width
      out.height = canvas.height
      const g = out.getContext('2d')
      if (!g) return canvas.toDataURL('image/png')
      g.fillStyle = optionsRef.current.settings.background
      g.fillRect(0, 0, out.width, out.height)
      g.drawImage(canvas, 0, 0)
      const hostSel = ':scope > canvas[data-scene-host][data-layer="scene"]'
      let host = canvas.parentElement
      while (host && !host.querySelector(hostSel)) host = host.parentElement
      const layer = host?.querySelector(hostSel) as HTMLCanvasElement | null
      // the host canvas also covers the axes: crop its plot region (top-left, same size as the candle canvas)
      if (layer && layer.width && layer.height)
        g.drawImage(layer, 0, 0, out.width, out.height, 0, 0, out.width, out.height)
      return out.toDataURL('image/png')
    }

    // Snapshot (Ctrl+Alt+S): render and read the WebGL buffer in the same task so it is not blank.
    const onSnapshot = () => {
      const a = document.createElement('a')
      a.href = composite()
      a.download = 'tradingplus-' + new Date().toISOString().replace(/[:.]/g, '-') + '.png'
      a.click()
    }
    window.addEventListener('tradingplus:snapshot', onSnapshot)
    // MCP render_chart: hand the current canvas back as a data URL (same synchronous redraw as the snapshot).
    const onCapture = (e: Event) => {
      ;(e as CustomEvent<{ done: (url: string) => void }>).detail.done(composite())
    }
    window.addEventListener('tradingplus:capture', onCapture)

    // ResizeObserver runs after layout and before paint, so redrawing here keeps the WebGL chart in the same frame as the scene canvas while a pane is dragged
    const handleResize = () => {
      schedule()
      redraw()
    }
    const observer = new ResizeObserver(handleResize)
    observer.observe(canvas)
    window.addEventListener('resize', handleResize)

    return () => {
      if (panRafRef.current) cancelAnimationFrame(panRafRef.current)
      observer.disconnect()
      window.removeEventListener('resize', handleResize)
      canvas.removeEventListener('wheel', onWheel)
      if (wheelRaf) cancelAnimationFrame(wheelRaf)
      window.removeEventListener('tradingplus:snapshot', onSnapshot)
      window.removeEventListener('tradingplus:capture', onCapture)
      renderer.destroy()
      rendererRef.current = null
    }
  }, [onViewport, schedule, redraw, panStepSeconds])
  // onViewport is now stable (App reads bars/displayBars via refs), so this effect no longer
  // recreates the renderer mid-pan — the previous teardown/re-init was the main drag stutter.

  // Invalidate whenever any render input changed.
  useLayoutEffect(() => {
    redrawNow()
  }, [bars, viewport, chartType, gridX, gridY, overlays, settings, showVolume, redrawNow])

  const magnetMode = useStore((s) => s.magnet)
  const ctrlDown = useStore((s) => s.ctrlDown)
  const activeTool = useStore((s) => s.tool)
  // Window-level crosshair tracking lives in useCrosshairTracking.ts
  useCrosshairTracking({
    canvasRef,
    vpRef,
    barsRef,
    crossVRef,
    crossHRef,
    lastPtrRef,
    rerunRef,
    pinRef,
    hideRef,
    onCrosshair
  })

  // Re-evaluate the snapped crosshair when magnet mode, tool, view or data change
  // without the pointer moving (e.g. toggling magnet, picking a tool, panning).
  useEffect(() => {
    rerunRef.current()
  }, [magnetMode, ctrlDown, activeTool, viewport, bars])

  // picking a drawing tool drops the pinned crosshair
  useEffect(() => {
    if (activeTool !== 'cursor' && activeTool !== 'crosshair' && pinRef.current) hideRef.current()
  }, [activeTool])

  // the replay start picker has its own cut line: drop the crosshair when it opens
  const picking = useStore((s) => s.replay.picking)
  useEffect(() => {
    if (picking) hideRef.current()
  }, [picking])

  return (
    <div className="absolute inset-0" style={{ background: settings.background }}>
      <ShadeContext.Provider value={shades.api}>{under}</ShadeContext.Provider>
      <canvas
        ref={canvasRef}
        className="absolute inset-0 h-full w-full cursor-crosshair touch-none select-none"
        role="img"
        aria-label="Price chart with OHLC bars; drag to pan, scroll to zoom"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      />
      {marqueeOn && (
        <div
          ref={marqueeElRef}
          className="pointer-events-none absolute border border-accent bg-accent/15"
        />
      )}
      <div
        ref={crossVRef}
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 left-0 top-0 z-[var(--z-chart-line)] w-px"
        style={{
          display: 'none',
          backgroundImage: `repeating-linear-gradient(to bottom, ${settings.crosshairColor} 0 4px, transparent 4px 8px)`
        }}
      />
      <div
        ref={crossHRef}
        aria-hidden="true"
        className="pointer-events-none absolute left-0 right-0 top-0 z-[var(--z-chart-line)] h-px"
        style={{
          display: 'none',
          backgroundImage: `repeating-linear-gradient(to right, ${settings.crosshairColor} 0 4px, transparent 4px 8px)`
        }}
      />
    </div>
  )
}
