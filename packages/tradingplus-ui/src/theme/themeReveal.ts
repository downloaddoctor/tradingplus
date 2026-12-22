import { flushSync } from 'react-dom'

type ViewTransition = { ready: Promise<void>; finished: Promise<void> }
type TransitionDocument = Document & {
  startViewTransition?: (update: () => void) => ViewTransition
}

// last tap or click: a label row can be tapped far from the control it toggles
let tap = { x: 0, y: 0, at: -Infinity }
window.addEventListener(
  'pointerup',
  (e) => {
    tap = { x: e.clientX, y: e.clientY, at: e.timeStamp }
  },
  true
)

/** Applies a theme change behind a circle that grows from the tap point (else the centre of `origin`). */
export function revealTheme(origin: Element, apply: () => void): void {
  const doc = document as TransitionDocument
  if (!doc.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    apply()
    return
  }
  const box = origin.getBoundingClientRect()
  const tapped = performance.now() - tap.at < 500
  const x = tapped ? tap.x : box.left + box.width / 2
  const y = tapped ? tap.y : box.top + box.height / 2
  const root = document.documentElement
  root.classList.add('theme-reveal')
  const transition = doc.startViewTransition(() => flushSync(apply))
  void transition.ready
    .then(() => {
      // percentages of the snapshot, not pixels: on phones it is taller than the viewport (browser bar) and
      // pixel positions landed far from the tap
      const group = getComputedStyle(root, '::view-transition-group(root)')
      const w = parseFloat(group.width) || window.innerWidth
      const h = parseFloat(group.height) || window.innerHeight
      const sy = y + Math.max(0, h - window.innerHeight)
      const r = Math.hypot(Math.max(x, w - x), Math.max(sy, h - sy))
      const at = `${(x / w) * 100}% ${(sy / h) * 100}%`
      // a circle() radius percentage is relative to the box diagonal / sqrt(2)
      const full = (r / (Math.hypot(w, h) / Math.SQRT2)) * 100
      root.animate(
        { clipPath: [`circle(0% at ${at})`, `circle(${full}% at ${at})`] },
        { duration: 600, easing: 'ease-in-out', pseudoElement: '::view-transition-new(root)' }
      )
    })
    .catch(() => undefined)
  void transition.finished.finally(() => root.classList.remove('theme-reveal'))
}
