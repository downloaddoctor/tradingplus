import { useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import { local } from '../data'

const DEFAULT_W = 416

// Console column width (drag its left edge, double-click resets); persisted. Spread separatorProps on the drag handle.
export function useConsoleResize() {
  const [consoleW, setConsoleW] = useState(() => {
    return local.getNumber('consoleW', DEFAULT_W, (v) => v >= 280 && v <= 900)
  })
  const dragRef = useRef(false)
  const separatorProps = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      dragRef.current = true
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (!dragRef.current) return
      const right = e.currentTarget.parentElement?.getBoundingClientRect().right ?? 0
      const max = Math.min(900, window.innerWidth - 360)
      setConsoleW(Math.round(Math.min(max, Math.max(280, right - e.clientX))))
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      dragRef.current = false
      e.currentTarget.releasePointerCapture(e.pointerId)
      local.setNumber('consoleW', consoleW)
    },
    onDoubleClick: () => {
      setConsoleW(DEFAULT_W)
      local.setNumber('consoleW', DEFAULT_W)
    }
  }
  return { consoleW, separatorProps }
}
