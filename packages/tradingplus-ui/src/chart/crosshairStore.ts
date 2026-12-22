import { useRef, useSyncExternalStore } from 'react'
import type { Bar } from '@tradingplus/chart-engine'

export interface CrosshairInfo {
  time: number
  price: number
}

// Crosshair position lives outside React state in App, so moving the pointer re-renders only the
// small label components that subscribe here, not the whole chart tree.
let current: CrosshairInfo | null = null
const listeners = new Set<() => void>()

export function setCrosshair(info: CrosshairInfo | null): void {
  if (info === null && current === null) return
  if (info && current && info.time === current.time && info.price === current.price) return
  current = info
  for (const l of listeners) l()
}

/** Non-reactive read of the latest crosshair (for key handlers). */
export function getCrosshair(): CrosshairInfo | null {
  return current
}

function subscribe(l: () => void): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** Non-React subscription: lets HTML labels move by ref with no React render per mouse move. */
export const subscribeCrosshair = subscribe

export function useCrosshair(): CrosshairInfo | null {
  return useSyncExternalStore(subscribe, () => current)
}

/** Time of the bar under the crosshair (null when hidden): unlike useCrosshairTime it changes only when the crosshair moves onto another bar, so legends do not render on every sub-bar move or pan frame. */
export function useCrosshairBarTime(bars: Bar[]): number | null {
  const ref = useRef(bars)
  ref.current = bars
  return useSyncExternalStore(subscribe, () => {
    if (!current) return null
    const b = ref.current
    if (b.length === 0) return null
    let lo = 0
    let hi = b.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (b[mid].time <= current.time) lo = mid
      else hi = mid - 1
    }
    return b[lo].time
  })
}

export function useCrosshairTime(): number | null {
  return useSyncExternalStore(subscribe, () => (current ? current.time : null))
}
