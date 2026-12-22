import { useSyncExternalStore } from 'react'

// Last price of the chart symbol, pushed from the live candles (stream / poll) so trade lines follow the chart at once instead of waiting for the 3 s quote poll.
let cur: { id: string; price: number } | null = null
const subs = new Set<() => void>()

export function setChartPrice(id: string, price: number | null): void {
  const next = price === null || !Number.isFinite(price) ? null : { id, price }
  if (cur === next || (cur && next && cur.id === next.id && cur.price === next.price)) return
  cur = next
  for (const s of subs) s()
}

const subscribe = (l: () => void) => {
  subs.add(l)
  return () => subs.delete(l)
}

/** The chart's own last price when id is the chart symbol, else null. */
export function useChartPrice(id: string | null): number | null {
  const v = useSyncExternalStore(subscribe, () => cur)
  return v && v.id === id ? v.price : null
}
