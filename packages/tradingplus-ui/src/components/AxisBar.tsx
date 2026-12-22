import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { panViewport, zoomPriceViewport, zoomViewport } from '@tradingplus/chart-engine'
import type { Viewport } from '@tradingplus/chart-engine'

interface AxisBarProps {
  orientation: 'price' | 'time'
  viewport: Viewport
  onViewport: (vp: Viewport) => void
  title?: string
  className: string
  children?: ReactNode
  panStepSeconds?: number
  onFit?: (xFrac: number) => void
  onManualStart?: () => void
}

/**
 * Interactive axis strip.
 *
 * Wheel zooms the range (price or time) anchored at the cursor. Dragging
 * emulates a pinch gesture: on the price axis, dragging UP expands the price
 * range (zoom out) and DOWN shrinks it (zoom in); on the time axis, dragging
 * RIGHT expands the time range and LEFT shrinks it.
 */
export function AxisBar({
  orientation,
  viewport,
  onViewport,
  title,
  className,
  children,
  panStepSeconds,
  onFit,
  onManualStart
}: AxisBarProps) {
  const ref = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ start: number; vp: Viewport } | null>(null)
  // Latest viewport mirrored into a ref so the once-attached handlers always see the current
  // viewport without re-binding listeners on every pan/zoom tick.
  const viewportRef = useRef(viewport)
  viewportRef.current = viewport
  // Axis drags are coalesced to one viewport update per animation frame; pointermove can
  // fire far faster than the display refresh, and the chart only needs the latest input.
  const pendingZoomRef = useRef<Viewport | null>(null)
  const zoomRafRef = useRef(0)

  useEffect(() => {
    const el = ref.current
    if (!el) return

    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      if (orientation === 'price') onManualStart?.()
      const vp = viewportRef.current
      if (e.shiftKey && orientation === 'time' && panStepSeconds) {
        const steps = Math.max(1, Math.abs(e.deltaY) / 100)
        const dir = e.deltaY > 0 ? 1 : -1
        onViewport({
          ...panViewport(vp, dir * steps * panStepSeconds * 3),
          top: vp.top,
          bottom: vp.bottom
        })
        return
      }
      const rect = el.getBoundingClientRect()
      const factor = Math.exp(e.deltaY * 0.0012)
      if (orientation === 'price') {
        if (rect.height < 1) return
        const frac = 1 - (e.clientY - rect.top) / rect.height
        const anchor = vp.bottom + frac * (vp.top - vp.bottom)
        onViewport(zoomPriceViewport(vp, anchor, factor))
      } else {
        if (rect.width < 1) return
        const frac = (e.clientX - rect.left) / rect.width
        const anchor = vp.left + frac * (vp.right - vp.left)
        onViewport({ ...zoomViewport(vp, anchor, factor), top: vp.top, bottom: vp.bottom })
      }
    }

    const onPointerDown = (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId)
      if (orientation === 'price') onManualStart?.()
      dragRef.current = {
        start: orientation === 'price' ? e.clientY : e.clientX,
        vp: viewportRef.current
      }
    }

    const onPointerMove = (e: PointerEvent) => {
      const d = dragRef.current
      if (!d) return
      const rect = el.getBoundingClientRect()
      let next: Viewport | null
      if (orientation === 'price') {
        if (rect.height < 1) return
        const dy = e.clientY - d.start
        if (Math.abs(dy) < 2) return
        // Drag up (dy < 0) -> factor < 1 -> price range SHRINKS (zoom in).
        // Drag down (dy > 0) -> factor > 1 -> price range EXPANDS (zoom out).
        // Anchored at the center so the chart stays put while the range changes.
        const factor = Math.exp((dy / rect.height) * 2.5)
        const span = d.vp.top - d.vp.bottom
        const anchor = d.vp.bottom + span * 0.5
        next = zoomPriceViewport(d.vp, anchor, factor)
      } else {
        if (rect.width < 1) return
        const dx = e.clientX - d.start
        const factor = Math.exp((dx / rect.width) * 2.5)
        const span = d.vp.right - d.vp.left
        // Keep the live price range (not the drag-start one) so sticky AUTO re-fits on every step.
        const live = viewportRef.current
        next = {
          ...zoomViewport(d.vp, d.vp.left + span * 0.5, factor),
          top: live.top,
          bottom: live.bottom
        }
      }
      pendingZoomRef.current = next
      if (!zoomRafRef.current) {
        zoomRafRef.current = requestAnimationFrame(() => {
          zoomRafRef.current = 0
          const p = pendingZoomRef.current
          pendingZoomRef.current = null
          if (p) onViewport(p)
        })
      }
    }

    const onPointerUp = (e: PointerEvent) => {
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId)
      if (zoomRafRef.current) {
        cancelAnimationFrame(zoomRafRef.current)
        zoomRafRef.current = 0
      }
      const p = pendingZoomRef.current
      pendingZoomRef.current = null
      dragRef.current = null
      if (p) onViewport(p)
    }

    const onPointerCancel = () => {
      if (zoomRafRef.current) {
        cancelAnimationFrame(zoomRafRef.current)
        zoomRafRef.current = 0
      }
      pendingZoomRef.current = null
      dragRef.current = null
    }

    el.addEventListener('wheel', onWheel, { passive: false })
    el.addEventListener('pointerdown', onPointerDown)
    el.addEventListener('pointermove', onPointerMove)
    el.addEventListener('pointerup', onPointerUp)
    el.addEventListener('pointercancel', onPointerCancel)
    return () => {
      if (zoomRafRef.current) cancelAnimationFrame(zoomRafRef.current)
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('pointerdown', onPointerDown)
      el.removeEventListener('pointermove', onPointerMove)
      el.removeEventListener('pointerup', onPointerUp)
      el.removeEventListener('pointercancel', onPointerCancel)
    }
  }, [orientation, onViewport, panStepSeconds, onManualStart])

  return (
    <div
      ref={ref}
      className={className}
      style={{ touchAction: 'none' }}
      title={title}
      onDoubleClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        onFit?.(r.width > 0 ? Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) : 1)
      }}
    >
      {children}
    </div>
  )
}
