import { useCallback, useRef } from 'react'

// tabbed dialogs: while open, the height only ratchets up to the tallest content shown so far, capped at max
export function useGrowOnly(enabled: boolean | undefined, max: string) {
  const observer = useRef<ResizeObserver | null>(null)
  return useCallback(
    (el: HTMLElement | null) => {
      observer.current?.disconnect()
      observer.current = null
      if (!el || !enabled) return
      let peak = 0
      const ro = new ResizeObserver(() => {
        if (el.offsetHeight <= peak) return
        peak = el.offsetHeight
        el.style.minHeight = 'min(' + peak + 'px, ' + max + ')'
      })
      ro.observe(el)
      observer.current = ro
    },
    [enabled, max]
  )
}
