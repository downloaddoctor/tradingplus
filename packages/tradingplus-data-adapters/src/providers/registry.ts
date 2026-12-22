import type { DataProvider } from './types'

// The one place that knows which providers exist. A provider file registers itself through registerProvider (see
// providers/index.ts); nothing else mutates or imports a provider list. Order = registration order (binance first).
const byId = new Map<string, DataProvider>()
let listed: readonly DataProvider[] = []

/** Adds a provider, or replaces the one with the same id (keeps its position). */
export function registerProvider(p: DataProvider): void {
  byId.set(p.id, p)
  listed = [...byId.values()]
}

/** Removes a provider (test lab teardown). */
export function unregisterProvider(id: string): void {
  if (byId.delete(id)) listed = [...byId.values()]
}

/** Every registered provider, in registration order. The array is replaced on change, never mutated. */
export const listProviders = (): readonly DataProvider[] => listed

export const getProvider = (id: string): DataProvider | undefined => byId.get(id)
