import { useCallback, useEffect, useRef, useState } from 'react'
import type { Viewport } from '@tradingplus/chart-engine'
import { useStore } from '../state/store'
import { GuideBar } from './GuideBar'
import { ScenePaint } from './SceneCanvas'
import { paintReplayCut } from './replayCutPaint'
import { setReplayCut } from '../chart/replayCutStore'

const SCISSORS =
  '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><line x1="20" y1="4" x2="8.12" y2="15.88"/><line x1="14.47" y1="14.48" x2="20" y2="20"/><line x1="8.12" y1="8.12" x2="12" y2="12"/>'
const CURSOR_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round"><g transform="rotate(-90 12 12)" stroke="#000" stroke-width="4.5">' +
  SCISSORS +
  '</g><g transform="rotate(-90 12 12)" stroke="#fff" stroke-width="2">' +
  SCISSORS +
  '</g></svg>'
const CURSOR_CSS =
  '[data-replay-pick], [data-replay-pick] * { cursor: url("data:image/svg+xml,' +
  encodeURIComponent(CURSOR_SVG) +
  '") 12 12, crosshair !important }'

// Replay start picker: the user pans/zooms freely, the mouse pointer becomes scissors, a thick
// vertical cut line follows it, everything right of the line is dimmed (the future), and a blue
// 'Re:' time label sits on the time axis. A click (not a drag) sets where the replay starts.
// Esc cancels.
export function ReplayPicker({
  viewport,
  firstTime,
  lastTime
}: {
  viewport: Viewport
  firstTime: number
  lastTime: number
}) {
  const ref = useRef<HTMLDivElement>(null)
  const vpRef = useRef(viewport)
  vpRef.current = viewport
  const [hover, setHover] = useState<{ x: number; time: number } | null>(null)

  useEffect(() => {
    const el = ref.current
    const host = el?.parentElement
    if (!el || !host) return
    host.setAttribute('data-replay-pick', '')
    let down: { x: number; y: number } | null = null

    const locate = (e: PointerEvent) => {
      const r = el.getBoundingClientRect()
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) {
        return null
      }
      if (!(e.target instanceof Node) || !host.contains(e.target)) return null
      if (e.target instanceof Element && e.target.closest('[data-replay-ui]')) return null
      const vp = vpRef.current
      const x = e.clientX - r.left
      const raw = vp.left + (x / (r.width || 1)) * (vp.right - vp.left)
      const time = Math.min(lastTime, Math.max(firstTime, Math.floor(raw / 60) * 60))
      return { x, time }
    }
    // touch has no hover: the cut line shows at once, a drag anywhere moves it (relative), a tap starts the replay
    const coarse = window.matchMedia('(pointer: coarse)').matches
    let press: { x: number; y: number; from: number; moved: boolean } | null = null
    let lineX = 0
    const place = (x: number) => {
      const r = el.getBoundingClientRect()
      const vp = vpRef.current
      lineX = Math.min(r.width, Math.max(0, x))
      const raw = vp.left + (lineX / (r.width || 1)) * (vp.right - vp.left)
      const time = Math.min(lastTime, Math.max(firstTime, Math.floor(raw / 60) * 60))
      setHover({ x: lineX, time })
      return time
    }
    if (coarse) place(el.getBoundingClientRect().width / 2)
    const start = (time: number) => {
      const st = useStore.getState()
      st.setLiveMode(false)
      st.setReplay({ active: true, playing: false, picking: false, time, start: time })
    }
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        if (!press) return
        const dx = e.clientX - press.x
        if (!press.moved && Math.hypot(dx, e.clientY - press.y) < 8) return
        press.moved = true
        e.stopPropagation()
        e.preventDefault()
        place(press.from + dx)
        return
      }
      setHover(locate(e))
    }
    const onDown = (e: PointerEvent) => {
      down = locate(e) ? { x: e.clientX, y: e.clientY } : null
      if (e.pointerType === 'touch') {
        press =
          down && e.isPrimary ? { x: e.clientX, y: e.clientY, from: lineX, moved: false } : null
      }
    }
    const onUp = (e: PointerEvent) => {
      const d = down
      down = null
      if (e.pointerType === 'touch') {
        const pr = press
        press = null
        if (pr && !pr.moved) start(place(lineX))
        return
      }
      if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) return
      const hit = locate(e)
      if (!hit) return
      start(hit.time)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') useStore.getState().setReplay({ picking: false })
    }
    window.addEventListener('pointermove', onMove, true)
    window.addEventListener('pointerdown', onDown)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('keydown', onKey)
    return () => {
      host.removeAttribute('data-replay-pick')
      window.removeEventListener('pointermove', onMove, true)
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('keydown', onKey)
    }
  }, [firstTime, lastTime])

  const width = ref.current?.clientWidth ?? 0
  const coarse = window.matchMedia('(pointer: coarse)').matches

  // sub-panes paint the same cut from the chart time under the line
  useEffect(() => {
    const span = viewport.right - viewport.left
    setReplayCut(hover && width > 0 ? viewport.left + (hover.x / width) * span : null)
  }, [hover, viewport, width])
  useEffect(() => () => setReplayCut(null), [])

  // the dimmed future and the cut line are painted on the shared scene canvas (below all HTML, plot region)
  const paint = useCallback(
    (ctx: CanvasRenderingContext2D, w: number, h: number) => {
      if (hover) paintReplayCut(ctx, hover.x, w, h)
    },
    [hover]
  )

  return (
    <div ref={ref} className="pointer-events-none absolute inset-0">
      <style>{CURSOR_CSS}</style>
      {hover && <ScenePaint z={1000} paint={paint} />}
      <GuideBar
        chip="Replay"
        text={
          coarse ? 'Drag to move the line, tap to start' : 'Click where the replay should start'
        }
        onCancel={() => useStore.getState().setReplay({ picking: false })}
        cancelLabel="Cancel replay"
      />
    </div>
  )
}
