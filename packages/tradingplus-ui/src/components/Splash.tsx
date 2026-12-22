import { useEffect, useState } from 'react'

// splash-open in styles.css
const OPEN_MS = 500
// the app counts as drawn after this long without a slow frame
const CALM_MS = 120
const SLOW_FRAME_MS = 50
// the loader plays its end animation (index.html, sp-*) this long before the circle opens
const END_MS = 900
const MAX_WAIT_MS = 1500

// Startup cover: plain background until the app is loaded and drawn, then a circle opens onto it.
export function Splash({ ready, onDone }: { ready: boolean; onDone: () => void }) {
  const [open, setOpen] = useState(false)
  // the chart's first render blocks the main thread: open after it, so the circle does not stall midway
  useEffect(() => {
    if (!ready) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      onDone()
      return
    }
    let raf = 0
    let last = performance.now()
    const t0 = last
    let calmFrom = last
    const start = () => {
      cancelAnimationFrame(raf)
      window.clearTimeout(fallback)
      setOpen(true)
    }
    const frame = () => {
      const now = performance.now()
      if (now - last > SLOW_FRAME_MS) calmFrom = now
      last = now
      if (now - calmFrom >= CALM_MS && now - t0 >= END_MS) start()
      else raf = requestAnimationFrame(frame)
    }
    // a page that renders no frames must not stay covered
    const fallback = window.setTimeout(start, MAX_WAIT_MS)
    raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
      window.clearTimeout(fallback)
    }
  }, [ready, onDone])
  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(onDone, OPEN_MS)
    return () => window.clearTimeout(timer)
  }, [open, onDone])
  // the loader itself is #boot in index.html (never re-created, so the ring does not restart); this cover only holds the background and the opening hole
  useEffect(() => {
    const boot = document.getElementById('boot')
    if (ready) boot?.classList.add('splash-load-end')
    return () => {
      if (ready) boot?.remove()
    }
  }, [ready])
  return <div className={open ? 'splash splash-go' : 'splash'} />
}
