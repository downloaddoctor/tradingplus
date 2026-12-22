import { BoundedMap, onCredentialChange } from '@tradingplus/data-adapters'
import { listBrokerModules } from './brokers/registry'

// one request per key for every reader of a broker account (orders panel, chart overlay); bounded, entries expire by ttl
const cache = new BoundedMap<string, Promise<unknown>>(64)

export function shared<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key)
  if (hit) return hit as Promise<T>
  const data = load()
  cache.set(key, data, ttlMs)
  data.catch(() => cache.delete(key))
  return data
}

// readers that keep a copy of a broker's data (chart overlay) reload when it is dropped, so nothing polls
const listeners = new Set<() => void>()

/** Calls fn after cached replies were dropped; returns the unsubscribe. */
export function onForget(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** Drops the cached replies of one broker, so the next read asks again. */
export function forget(prefix: string): void {
  for (const key of cache.keys()) if (key.startsWith(prefix)) cache.delete(key)
  for (const fn of listeners) fn()
}

/** An order was placed or cancelled: drop the account data now and once more after the fill had time to arrive. */
export function ordersChanged(): void {
  const drop = () => {
    for (const k of listBrokerModules().flatMap((m) => m.staleKeys)) {
      for (const key of cache.keys()) if (key.startsWith(k)) cache.delete(key)
    }
    for (const fn of listeners) fn()
  }
  drop()
  setTimeout(drop, 3000)
}

// another login must not see the previous account's replies
onCredentialChange(() => cache.clear())
