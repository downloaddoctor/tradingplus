import { useSyncExternalStore } from 'react'

// Chart time under the replay cut line while the start picker is open (null otherwise). The picker
// writes it, every pane (main plot, sub-panes) paints the dim and the line from it.
let current: number | null = null
const listeners = new Set<() => void>()

export function setReplayCut(time: number | null): void {
  if (time === current) return
  current = time
  for (const l of listeners) l()
}

function subscribe(l: () => void): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useReplayCut(): number | null {
  return useSyncExternalStore(subscribe, () => current)
}
