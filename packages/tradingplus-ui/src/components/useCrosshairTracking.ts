import { useEffect } from 'react'
import type { MutableRefObject, RefObject } from 'react'
import { useStore } from '../state/store'
import { snapCrosshair } from '../chart/crosshairSnap'
import type { Bar, Viewport } from '@tradingplus/chart-engine'

interface CrosshairState {
  x: number
  y: number
  time: number
  price: number
}

/** Move the crosshair lines onto the pointer (null hides them); no React render, no canvas paint. */
function placeCrosshair(
  v: HTMLDivElement | null,
  h: HTMLDivElement | null,
  c: CrosshairState | null
): void {
  if (!v || !h) return
  if (!c) {
    v.style.display = 'none'
    h.style.display = 'none'
    return
  }
  v.style.display = 'block'
  h.style.display = 'block'
  v.style.transform = `translateX(${Math.round(c.x)}px)`
  h.style.transform = `translateY(${Math.round(c.y)}px)`
}

/** Phones only: there the crosshair appears on press-and-hold and stays until a tap. */
export const isPhone = () => window.matchMedia('(max-width: 767px) and (pointer: coarse)').matches

interface Deps {
  canvasRef: RefObject<HTMLCanvasElement | null>
  vpRef: MutableRefObject<Viewport>
  barsRef: MutableRefObject<Bar[]>
  crossVRef: RefObject<HTMLDivElement | null>
  crossHRef: RefObject<HTMLDivElement | null>
  lastPtrRef: MutableRefObject<{ x: number; y: number } | null>
  rerunRef: MutableRefObject<() => void>
  pinRef: MutableRefObject<{ x: number; y: number } | null>
  hideRef: MutableRefObject<() => void>
  onCrosshair: (info: { time: number; price: number } | null) => void
}

export function useCrosshairTracking({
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
}: Deps) {
  // Crosshair tracks the pointer at window level so it keeps working while a drawing
  // tool is active (the drawing overlay sits above the canvas and swallows pointer events).
  // With a magnet on it snaps to the nearest bar OHLC level only while drawing or while moving/resizing a drawing; free movement stays unsnapped.
  useEffect(() => {
    const run = (cx: number, cy: number) => {
      // the replay cut line is the only guide while the start picker is open
      if (useStore.getState().replay.picking) {
        placeCrosshair(crossVRef.current, crossHRef.current, null)
        onCrosshair(null)
        return
      }
      const canvas = canvasRef.current
      const vp = vpRef.current
      if (!canvas || !vp) return
      const rect = canvas.getBoundingClientRect()
      if (rect.width < 1 || rect.height < 1) return
      const x = cx - rect.left
      const y = cy - rect.top
      if (
        x >= 0 &&
        x <= rect.width &&
        y > rect.height &&
        document.elementFromPoint(cx, cy)?.closest('[data-subpane]')
      ) {
        const t = vp.left + (x / rect.width) * (vp.right - vp.left)
        const cv = crossVRef.current
        const ch = crossHRef.current
        if (cv && ch) {
          cv.style.display = 'block'
          cv.style.transform = 'translateX(' + Math.round(x) + 'px)'
          ch.style.display = 'none'
        }
        onCrosshair({ time: t, price: NaN })
        return
      }
      if (x < 0 || y < 0 || x > rect.width || y > rect.height) {
        placeCrosshair(crossVRef.current, crossHRef.current, null)
        onCrosshair(null)
        return
      }
      const st = useStore.getState()
      const drawing = st.tool !== 'cursor' && st.tool !== 'crosshair'
      // Ctrl held flips the magnet: off becomes weak, weak/strong become off
      const eff = st.ctrlDown ? (st.magnet === 'off' ? 'weak' : 'off') : st.magnet
      const snap = eff !== 'off' && (drawing || st.drawingDrag)
      const {
        x: sx,
        y: sy,
        time,
        price
      } = snapCrosshair(vp, rect.width, rect.height, x, y, barsRef.current, eff, snap)
      placeCrosshair(crossVRef.current, crossHRef.current, { x: sx, y: sy, time, price })
      onCrosshair({ time, price })
    }
    // One crosshair update per frame: pointermove can fire at 100+ Hz and each run() sets
    // React state here and in App, so coalescing avoids re-rendering the tree per event.
    let moveRaf = 0
    const toolActive = () => {
      const { tool } = useStore.getState()
      return tool !== 'cursor' && tool !== 'crosshair'
    }
    const onMove = (e: PointerEvent) => {
      // while drawing, a finger aims through 'tradingplus:aim'; on a phone the canvas pins the crosshair otherwise
      if (e.pointerType === 'touch') {
        if (toolActive()) return
        if (isPhone() && !useStore.getState().drawingDrag) return
      }
      lastPtrRef.current = { x: e.clientX, y: e.clientY }
      if (moveRaf) return
      moveRaf = requestAnimationFrame(() => {
        moveRaf = 0
        const p = lastPtrRef.current
        if (p) run(p.x, p.y)
      })
    }
    rerunRef.current = () => {
      const p = lastPtrRef.current
      if (p) run(p.x, p.y)
    }
    const hide = () => {
      pinRef.current = null
      lastPtrRef.current = null
      placeCrosshair(crossVRef.current, crossHRef.current, null)
      onCrosshair(null)
    }
    hideRef.current = hide
    const onLeave = (e: Event) => {
      // lifting a finger also fires pointerleave; a phone keeps its pinned crosshair
      if ((e as PointerEvent).pointerType === 'touch' && (isPhone() || toolActive())) return
      hide()
    }
    const onAim = (e: Event) => {
      const p = (e as CustomEvent<{ x: number; y: number } | null>).detail
      if (!p) {
        hide()
        return
      }
      lastPtrRef.current = p
      run(p.x, p.y)
    }
    window.addEventListener('tradingplus:aim', onAim)
    const onTouchEnd = (e: PointerEvent) => {
      if (e.pointerType === 'touch' && isPhone() && !pinRef.current && !toolActive()) hide()
    }
    window.addEventListener('pointerup', onTouchEnd)
    window.addEventListener('pointercancel', onTouchEnd)
    window.addEventListener('pointermove', onMove)
    document.documentElement.addEventListener('pointerleave', onLeave)
    window.addEventListener('blur', onLeave)
    return () => {
      if (moveRaf) cancelAnimationFrame(moveRaf)
      window.removeEventListener('tradingplus:aim', onAim)
      window.removeEventListener('pointerup', onTouchEnd)
      window.removeEventListener('pointercancel', onTouchEnd)
      window.removeEventListener('pointermove', onMove)
      document.documentElement.removeEventListener('pointerleave', onLeave)
      window.removeEventListener('blur', onLeave)
    }
  }, [onCrosshair])
}
