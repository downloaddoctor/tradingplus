import { useEffect, useLayoutEffect, useRef } from 'react'

const ROW = 24

/** Phone picker like TradingView's: swipe up or down, endless loop, tap for the full list. */
export function Wheel({
  items,
  value,
  onPick,
  onTap,
  label,
  className = ''
}: {
  items: { key: string; label: string }[]
  value: string
  onPick: (key: string) => void
  onTap: () => void
  label: string
  className?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const timer = useRef(0)
  const touching = useRef(false)
  const n = items.length
  const loop = n > 1
  const index = Math.max(
    0,
    items.findIndex((i) => i.key === value)
  )
  // many identical copies (at least 200 spare rows); the scroll returns to the middle one only once it has settled,
  // because moving scrollTop during a phone's momentum scroll makes the text jitter
  const copies = loop ? 2 * Math.ceil(100 / n) + 1 : 1
  const mid = loop ? ((copies - 1) / 2) * n : 0
  const shown = Array.from({ length: copies }, () => items).flat()

  useLayoutEffect(() => {
    if (ref.current) ref.current.scrollTop = (mid + index) * ROW
  }, [index, mid])
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const onScroll = () => {
    // pick only once the scroll has settled, so flicking past values does not load each one
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      const el = ref.current
      if (!el || touching.current) return
      const i = ((Math.round(el.scrollTop / ROW) % n) + n) % n
      const home = (mid + i) * ROW
      if (Math.abs(el.scrollTop - home) >= ROW) el.scrollTop = home
      const item = items[i]
      if (item && item.key !== value) onPick(item.key)
    }, 300)
  }

  return (
    <div
      ref={ref}
      role="listbox"
      aria-label={label}
      onScroll={onScroll}
      onTouchStart={() => {
        touching.current = true
        window.clearTimeout(timer.current)
      }}
      onTouchEnd={() => {
        touching.current = false
        onScroll()
      }}
      onTouchCancel={() => {
        touching.current = false
        onScroll()
      }}
      className={
        'no-scrollbar h-11 [transform:translateZ(0)] snap-y snap-mandatory overflow-y-auto overscroll-contain py-2.5 [mask-image:linear-gradient(transparent,#000_30%,#000_70%,transparent)] ' +
        className
      }
    >
      {shown.map((i, k) => (
        <button
          key={k + ':' + i.key}
          type="button"
          role="option"
          aria-selected={i.key === value}
          onClick={onTap}
          className="block h-6 w-full snap-center truncate px-2 text-start text-sm font-semibold leading-6 text-fg"
        >
          {i.label}
        </button>
      ))}
    </div>
  )
}
