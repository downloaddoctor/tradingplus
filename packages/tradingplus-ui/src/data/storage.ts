import type { Drawing } from '../state/types'
import { kv } from './index'

// Compatibility surface over the data layer (src/data/): every caller keeps loadKv / saveKv.
export const loadKv = <T>(key: string, fallback: T): Promise<T> => kv.load(key, fallback)

/** False when the value could not be stored. `delay` (ms) coalesces rapid writes of one key. */
export const saveKv = (key: string, value: unknown, delay = 0): Promise<boolean> =>
  kv.save(key, value, delay)

export async function loadDrawings(): Promise<Drawing[]> {
  const v = await loadKv<unknown>('drawings', [])
  return Array.isArray(v) ? (v as Drawing[]) : []
}
