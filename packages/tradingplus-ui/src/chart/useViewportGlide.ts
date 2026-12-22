import { useEffect, useRef } from 'react'
import type { MutableRefObject } from 'react'
import type { Bar, Viewport } from '@tradingplus/chart-engine'

interface Deps {
  viewport: MutableRefObject<Viewport | null>
  displayBars: MutableRefObject<Bar[]>
  onViewport: (vp: Viewport) => void
  enableAutoFit: () => void
  marginRight: number
}

export interface ViewportGlide {
  glide: MutableRefObject<(target: number) => void>
  scrollLatest: MutableRefObject<() => void>
  // accumulated closeGaps time shift: prependOlder adds to it, a running glide carries it along
  shift: MutableRefObject<number>
}

// Eased viewport glides (prev/next navigation, scroll to latest) and the Alt+Shift+Right shortcut.
export function useViewportGlide(d: Deps): ViewportGlide {
  const viewportRef = d.viewport
  const animRef = useRef(0)
  const shiftRef = useRef(0)
  // Last left edge a running glide applied: viewportRef lags a render behind, so a chained glide starts from this, not from the stale view.
  const leftRef = useRef<number | null>(null)
  const targetRef = useRef(0)
  const glideRef = useRef<(target: number) => void>(() => {})
  // Glides the view so its left edge lands on `target`, keeping the span: ease-in-out cubic, 350-900ms (longer for farther jumps).
  glideRef.current = (target: number) => {
    const vp = viewportRef.current
    if (!vp) return
    const span = vp.right - vp.left
    // A glide already running (rapid prev/next): only retarget it. The running loop keeps its own position and
    // eases on towards the newest target, so nothing restarts from a stale view.
    leftRef.current = leftRef.current ?? vp.left
    if (animRef.current !== 0) {
      targetRef.current = target
      return
    }
    const from = vp.left
    targetRef.current = target
    const first = target
    const dist = Math.abs(target - from) / (span || 1)
    const ms = Math.min(900, Math.max(350, 350 + Math.log2(1 + dist) * 120))
    const t0 = performance.now()
    let sPrev = shiftRef.current
    let acc = 0
    let follow = false
    let l = from
    let last = t0
    const step = (now: number) => {
      const cur = viewportRef.current
      if (!cur) {
        animRef.current = 0
        leftRef.current = null
        return
      }
      // closeGaps shifts (older bars prepended) move the whole timeline: carry them along
      const sh = shiftRef.current - sPrev
      sPrev = shiftRef.current
      acc += sh
      targetRef.current += sh
      if (targetRef.current !== first + acc) follow = true
      let done = false
      if (!follow) {
        const k = Math.min(1, (now - t0) / ms)
        const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2
        l = from + acc + (first - from) * e
        done = k >= 1
      } else {
        const dt = Math.min(48, now - last)
        const tgt = targetRef.current
        l += sh + (tgt - l) * (1 - Math.exp(-dt / 70))
        if (Math.abs(tgt - l) < span * 0.0005) {
          l = tgt
          done = true
        }
      }
      last = now
      leftRef.current = l
      if (Math.abs(l - cur.left) > 1e-9) d.onViewport({ ...cur, left: l, right: l + span })
      animRef.current = done ? 0 : requestAnimationFrame(step)
      if (done) leftRef.current = null
    }
    animRef.current = requestAnimationFrame(step)
  }
  // User input (wheel, pointer down) cancels a running glide so it never fights the gesture.
  useEffect(() => {
    const stop = () => {
      if (animRef.current) cancelAnimationFrame(animRef.current)
      animRef.current = 0
      leftRef.current = null
    }
    window.addEventListener('tradingplus:cancel-glide', stop)
    return () => window.removeEventListener('tradingplus:cancel-glide', stop)
  }, [])
  // Scroll to the most recent bar (button and Alt+Shift+Right): keeps the zoom, puts the last candle at the right margin.
  const scrollLatestRef = useRef<() => void>(() => {})
  scrollLatestRef.current = () => {
    const vp = viewportRef.current
    const bs = d.displayBars.current
    if (!vp || bs.length === 0) return
    const span = vp.right - vp.left
    const keep = Math.min(0.99, Math.max(0.5, 1 - d.marginRight / 100))
    const left = bs[bs.length - 1].time - span * keep
    d.enableAutoFit()
    window.dispatchEvent(new Event('tradingplus:collapse-nav'))
    glideRef.current(left)
  }
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.altKey && e.shiftKey && e.key === 'ArrowRight') {
        e.preventDefault()
        scrollLatestRef.current()
      }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])
  return { glide: glideRef, scrollLatest: scrollLatestRef, shift: shiftRef }
}
