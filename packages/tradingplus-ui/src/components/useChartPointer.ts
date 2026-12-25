import { useCallback, useEffect, useRef, useState } from 'react'
import type { MutableRefObject, PointerEvent as ReactPointerEvent } from 'react'
import {
  fractionPrice,
  panPriceViewport,
  realTime,
  panViewport,
  zoomViewport
} from '@tradingplus/chart-engine'
import type { Viewport } from '@tradingplus/chart-engine'
import { useStore } from '../state/store'
import { openPriceMenu } from './CrosshairMenu'
import { isPhone } from './useCrosshairTracking'

interface ChartPointerDeps {
  interactive: boolean
  onViewport: (vp: Viewport, opts?: { priceShift?: number }) => void
  vpRef: MutableRefObject<Viewport>
  lastPtrRef: MutableRefObject<{ x: number; y: number } | null>
  rerunRef: MutableRefObject<() => void>
  pinRef: MutableRefObject<{ x: number; y: number } | null>
  hideRef: MutableRefObject<() => void>
}

/** Pointer gestures on the candle canvas: drag pan with inertia, pinch zoom, marquee select, hold and pinned crosshair. */
export function useChartPointer({
  interactive,
  onViewport,
  vpRef,
  lastPtrRef,
  rerunRef,
  pinRef,
  hideRef
}: ChartPointerDeps) {
  const dragRef = useRef<{ x: number; y: number; vp: Viewport } | null>(null)
  // Older history changes chart time of every bar (closeGaps): rebase a running drag so it keeps panning from the shifted view.
  useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent<number>).detail
      if (Number.isFinite(d)) {
        const v = vpRef.current
        vpRef.current = { ...v, left: v.left + d, right: v.right + d }
      }
      const drag = dragRef.current
      if (drag && Number.isFinite(d))
        drag.vp = { ...drag.vp, left: drag.vp.left + d, right: drag.vp.right + d }
      const pp = pendingPanRef.current
      if (pp && Number.isFinite(d))
        pendingPanRef.current = { ...pp, left: pp.left + d, right: pp.right + d }
    }
    window.addEventListener('tradingplus:time-shift', h)
    return () => window.removeEventListener('tradingplus:time-shift', h)
  }, [])
  const pendingShiftRef = useRef(0)
  // Drag pans are coalesced to one viewport update per animation frame: pointermove can
  // fire at 100+ Hz, but the chart only needs the latest pointer position each frame.
  // Flushing once per rAF keeps panning smooth without flooding React with state updates.
  const pendingPanRef = useRef<Viewport | null>(null)
  // touch: active fingers and the two-finger pinch that zooms time around the midpoint
  const touchRef = useRef(new Map<number, { x: number; y: number }>())
  const pinchRef = useRef<{ dist: number; vp: Viewport } | null>(null)
  const panRafRef = useRef(0)
  // Recent pointer samples (time, x) for release velocity; inertia keeps the chart gliding.
  const samplesRef = useRef<{ t: number; x: number }[]>([])
  const inertiaRef = useRef(0)
  // Vertical dead zone: a drag that is mostly horizontal never touches the price range (so AUTO survives);
  // once vertical movement passes VDEAD px it latches and the price pans from that point on.
  const vLatchRef = useRef<number | null>(null)
  const VDEAD = 28
  const stopInertia = () => {
    window.dispatchEvent(new Event('tradingplus:cancel-glide'))
    if (inertiaRef.current) cancelAnimationFrame(inertiaRef.current)
    inertiaRef.current = 0
  }
  useEffect(() => stopInertia, [])
  // Ctrl + drag on empty chart = marquee (blue box) that selects every drawing it touches.
  const marqueeRef = useRef<{ x: number; y: number; base: string[] } | null>(null)
  // the box is moved by direct style writes (no React render per pointer move)
  const marqueeBoxRef = useRef<HTMLDivElement | null>(null)
  const [marqueeOn, setMarqueeOn] = useState(false)
  // mount-only ref: a React re-render must never rewrite the style the pointer handler set
  const marqueeElRef = useCallback((el: HTMLDivElement | null) => {
    marqueeBoxRef.current = el
    const mq = marqueeRef.current
    if (el && mq) {
      el.style.left = mq.x + 'px'
      el.style.top = mq.y + 'px'
      el.style.width = '0px'
      el.style.height = '0px'
    }
  }, [])

  const pinDragRef = useRef<{
    x: number
    y: number
    from: { x: number; y: number }
    moved: boolean
  } | null>(null)
  const pinAt = (x: number, y: number) => {
    pinRef.current = { x, y }
    lastPtrRef.current = { x, y }
    rerunRef.current()
  }

  // touch has no right button: holding a finger still pins the crosshair on a phone
  // (its "+" button opens the price menu) and opens the price menu on wider touch screens
  const holdRef = useRef<{ timer: number; x: number; y: number } | null>(null)
  const clearHold = () => {
    if (holdRef.current) window.clearTimeout(holdRef.current.timer)
    holdRef.current = null
  }
  useEffect(() => clearHold, [])
  const startHold = (target: HTMLCanvasElement, x: number, y: number) => {
    const timer = window.setTimeout(() => {
      holdRef.current = null
      dragRef.current = null
      samplesRef.current = []
      if (isPhone()) {
        pinDragRef.current = { x, y, from: { x, y }, moved: true }
        pinAt(x, y)
        return
      }
      lastPtrRef.current = { x, y }
      rerunRef.current()
      openPriceMenu({
        defaultPrevented: false,
        target,
        clientX: x,
        clientY: y,
        preventDefault: () => {}
      } as unknown as Parameters<typeof openPriceMenu>[0])
    }, 500)
    holdRef.current = { timer, x, y }
  }

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!interactive) return
    clearHold()
    const pin = e.pointerType === 'touch' && isPhone() ? pinRef.current : null
    // bar replay picking has its own press-and-hold
    if (e.pointerType === 'touch' && e.isPrimary && !pin && !useStore.getState().replay.picking)
      startHold(e.currentTarget, e.clientX, e.clientY)
    if (e.pointerType === 'touch') {
      touchRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (touchRef.current.size === 2 && vpRef.current) {
        const [a, b] = [...touchRef.current.values()]
        pinchRef.current = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, vp: vpRef.current }
        pinDragRef.current = null
        dragRef.current = null
        samplesRef.current = []
        cancelAnimationFrame(panRafRef.current)
        panRafRef.current = 0
        pendingPanRef.current = null
        stopInertia()
        e.currentTarget.setPointerCapture(e.pointerId)
        return
      }
    }
    if (pin) {
      // a pinned crosshair takes the finger: drag moves it, a tap hides it
      stopInertia()
      e.currentTarget.setPointerCapture(e.pointerId)
      pinDragRef.current = { x: e.clientX, y: e.clientY, from: pin, moved: false }
      return
    }
    const st = useStore.getState()
    if (e.ctrlKey || e.metaKey) {
      const r = e.currentTarget.getBoundingClientRect()
      const x = e.clientX - r.left
      const y = e.clientY - r.top
      const base = st.selectedIds.length > 0 ? st.selectedIds : st.selectedId ? [st.selectedId] : []
      if (st.drawingSettingsId) st.setDrawingSettingsId(null)
      e.currentTarget.setPointerCapture(e.pointerId)
      marqueeRef.current = { x, y, base }
      setMarqueeOn(true)
      return
    }
    if (st.selectedId || st.selectedIds.length > 0) st.selectDrawing(null)
    if (st.drawingSettingsId) st.setDrawingSettingsId(null)
    const vp = vpRef.current
    if (!vp) return
    stopInertia()
    samplesRef.current = []
    vLatchRef.current = null
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = { x: e.clientX, y: e.clientY, vp }
    // Grab cursor while the chart is dragged (panned).
    e.currentTarget.style.cursor = 'grabbing'
  }

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const hold = holdRef.current
    if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 8) clearHold()
    if (e.pointerType === 'touch' && touchRef.current.has(e.pointerId)) {
      touchRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
      const pinch = pinchRef.current
      if (pinch && touchRef.current.size >= 2) {
        const box = e.currentTarget.getBoundingClientRect()
        const [a, b] = [...touchRef.current.values()]
        const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1
        if (box.width >= 1) {
          const mid = ((a.x + b.x) / 2 - box.left) / box.width
          const anchor = pinch.vp.left + mid * (pinch.vp.right - pinch.vp.left)
          const live = vpRef.current
          onViewport({
            ...zoomViewport(pinch.vp, anchor, pinch.dist / dist),
            top: live?.top ?? pinch.vp.top,
            bottom: live?.bottom ?? pinch.vp.bottom
          })
        }
        return
      }
    }
    const rect = e.currentTarget.getBoundingClientRect()
    if (rect.width < 1 || rect.height < 1) return
    const pd = pinDragRef.current
    if (pd && e.pointerType === 'touch') {
      const dx = e.clientX - pd.x
      const dy = e.clientY - pd.y
      if (Math.hypot(dx, dy) > 8) pd.moved = true
      if (pd.moved)
        pinAt(
          Math.min(Math.max(pd.from.x + dx, rect.left), rect.right - 1),
          Math.min(Math.max(pd.from.y + dy, rect.top), rect.bottom - 1)
        )
      return
    }
    const x = e.clientX - rect.left
    const y = e.clientY - rect.top
    const vp = vpRef.current
    const mq = marqueeRef.current
    if (mq && vp && interactive) {
      const cx = Math.min(Math.max(x, 0), rect.width)
      const cy = Math.min(Math.max(y, 0), rect.height)
      const box = marqueeBoxRef.current
      if (box) {
        box.style.left = Math.min(mq.x, cx) + 'px'
        box.style.top = Math.min(mq.y, cy) + 'px'
        box.style.width = Math.abs(cx - mq.x) + 'px'
        box.style.height = Math.abs(cy - mq.y) + 'px'
      }
      const span = vp.right - vp.left || 1
      const t0 = realTime(vp.left + (Math.min(mq.x, cx) / rect.width) * span)
      const t1 = realTime(vp.left + (Math.max(mq.x, cx) / rect.width) * span)
      const pTop = fractionPrice(vp, 1 - Math.min(mq.y, cy) / rect.height)
      const pBot = fractionPrice(vp, 1 - Math.max(mq.y, cy) / rect.height)
      const st = useStore.getState()
      const hit = st.hideAll
        ? []
        : st.drawings
            .filter((d) => {
              if (d.visible === false || d.points.length === 0) return false
              const ts = d.points.map((p) => p.time)
              const ps = d.points.map((p) => p.price)
              const okT = d.tool === 'hline' || (Math.max(...ts) >= t0 && Math.min(...ts) <= t1)
              const okP = d.tool === 'vline' || (Math.max(...ps) >= pBot && Math.min(...ps) <= pTop)
              return okT && okP
            })
            .map((d) => d.id)
      const ids = Array.from(new Set([...mq.base, ...hit]))
      // write the store only when the hit set changed, so a drag does not re-render subscribers per move
      const cur = st.selectedIds
      if (cur.length !== ids.length || ids.some((id, i) => cur[i] !== id)) {
        useStore.setState({ selectedIds: ids, selectedId: ids[0] ?? null })
      }
      return
    }
    const drag = dragRef.current
    if (!drag || !vp || !interactive) return
    // Grab-and-move panning: horizontal drag pans time, vertical drag pans
    // price. Price-range zoom lives on the price axis only.
    const dxPx = e.clientX - drag.x
    const dyPx = e.clientY - drag.y
    const now = performance.now()
    samplesRef.current.push({ t: now, x: e.clientX })
    while (samplesRef.current.length > 2 && now - samplesRef.current[0].t > 100) {
      samplesRef.current.shift()
    }
    const span = drag.vp.right - drag.vp.left || 1
    const dt = (dxPx / rect.width) * span
    // dp = cumulative vertical drag since grab (price units); sent as priceShift so sticky AUTO
    // can judge it against the auto-fit range of the current time window.
    if (vLatchRef.current === null && Math.abs(dyPx) > VDEAD) vLatchRef.current = dyPx
    const dyEff = vLatchRef.current === null ? 0 : dyPx - vLatchRef.current
    const dp = (dyEff / rect.height) * (drag.vp.top - drag.vp.bottom || 1)
    pendingPanRef.current = panPriceViewport(panViewport(drag.vp, -dt), dp)
    pendingShiftRef.current = dp
    if (!panRafRef.current) {
      panRafRef.current = requestAnimationFrame(() => {
        panRafRef.current = 0
        const p = pendingPanRef.current
        const s = pendingShiftRef.current
        pendingPanRef.current = null
        if (p) onViewport(p, { priceShift: s })
      })
    }
  }

  const handlePointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    clearHold()
    if (e.pointerType === 'touch') {
      touchRef.current.delete(e.pointerId)
      const pd = pinDragRef.current
      if (pd && !pinchRef.current) {
        pinDragRef.current = null
        if (!pd.moved && e.type === 'pointerup') hideRef.current()
        if (e.currentTarget.hasPointerCapture(e.pointerId))
          e.currentTarget.releasePointerCapture(e.pointerId)
        return
      }
      if (pinchRef.current) {
        if (touchRef.current.size < 2) pinchRef.current = null
        // the finger left over does not continue as a drag
        dragRef.current = null
        samplesRef.current = []
        e.currentTarget.style.cursor = ''
        if (e.currentTarget.hasPointerCapture(e.pointerId))
          e.currentTarget.releasePointerCapture(e.pointerId)
        return
      }
    }
    marqueeRef.current = null
    setMarqueeOn(false)
    e.currentTarget.style.cursor = ''
    if (panRafRef.current) {
      cancelAnimationFrame(panRafRef.current)
      panRafRef.current = 0
    }
    const pending = pendingPanRef.current
    const pendingShift = pendingShiftRef.current
    pendingPanRef.current = null
    const wasDrag = dragRef.current
    dragRef.current = null
    if (pending) onViewport(pending, { priceShift: pendingShift })
    // Inertia: continue horizontally with the release velocity and decay it smoothly.
    const sm = samplesRef.current
    samplesRef.current = []
    const width = e.currentTarget.getBoundingClientRect().width
    if (
      wasDrag &&
      interactive &&
      sm.length >= 2 &&
      width > 0 &&
      performance.now() - sm[sm.length - 1].t < 60
    ) {
      const a = sm[0]
      const b = sm[sm.length - 1]
      let v = b.t > a.t ? (b.x - a.x) / (b.t - a.t) : 0
      if (Math.abs(v) > 0.05) {
        let last = performance.now()
        const tick = () => {
          const t = performance.now()
          const dt = Math.min(48, t - last)
          last = t
          const cur = vpRef.current
          if (!cur) return
          const span = cur.right - cur.left || 1
          onViewport(panViewport(cur, -((v * dt) / width) * span))
          v *= Math.exp(-dt / 420)
          inertiaRef.current = Math.abs(v) > 0.01 ? requestAnimationFrame(tick) : 0
        }
        inertiaRef.current = requestAnimationFrame(tick)
      }
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
  }

  return {
    panRafRef,
    marqueeOn,
    marqueeElRef,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp
  }
}
