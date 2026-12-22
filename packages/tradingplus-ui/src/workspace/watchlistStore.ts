import { useSyncExternalStore } from 'react'
import { instrumentId, market, parseInstrument } from '@tradingplus/data-adapters'
import { local } from '../data'

// The watchlist (favorites): one shared list so the panel, the chart legend and the symbol search stay in step.
export interface WatchItem {
  providerId: string
  symbol: string
}

const KEY = 'watchlist'
const listeners = new Set<() => void>()

// The stored list (an emptied list stays empty), else every provider's default symbols.
function load(): WatchItem[] {
  const saved = local.getArray<WatchItem, null>(KEY, null)
  if (saved) return saved
  return market
    .providers()
    .flatMap((p) => p.symbols.map((s) => ({ providerId: p.id, symbol: s.symbol })))
}

let items = load()

export const getWatchItems = (): WatchItem[] => items

export function setWatchItems(next: WatchItem[]): void {
  items = next
  local.setArray(KEY, next)
  listeners.forEach((l) => l())
}

export const watchKey = (i: WatchItem): string => instrumentId(i.providerId, i.symbol)

const isWatched = (id: string): boolean => items.some((i) => watchKey(i) === id)

/** Adds the instrument to the watchlist, or removes it when it is already there. */
export function toggleWatch(id: string): void {
  if (isWatched(id)) {
    setWatchItems(items.filter((i) => watchKey(i) !== id))
    return
  }
  const x = parseInstrument(id)
  if (x) setWatchItems([...items, { providerId: x.provider.id, symbol: x.symbol }])
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

export const useWatchItems = (): WatchItem[] => useSyncExternalStore(subscribe, getWatchItems)

/** True while the instrument is in the watchlist. */
export const useIsWatched = (id: string): boolean =>
  useSyncExternalStore(subscribe, () => isWatched(id))
