// Sync model: every synced thing is an item with its own version. The newest version of an item wins, a deletion is
// a version too (tombstone), and merging gives the same result in any order. Pure: no stores, no network.

interface Stamp {
  // edit time in ms, 0 = existed before tracking began
  t: number
  // device that made the edit, breaks ties
  by: string
  // hash of the value, '' for a deletion
  h: string
  del?: boolean
}
export type Meta = Record<string, Stamp>
export type Items = Record<string, unknown>
// The synced sections (sync.ts holds their labels, syncSections.ts their readers and writers)
export type Sec =
  | 'templates'
  | 'scripts'
  | 'watchlist'
  | 'notes'
  | 'appearance'
  | 'toolbar'
  | 'orders'
  | 'paper'
  | 'credentials'
  | 'drawings'
  | 'journal'
  | 'alerts'
export interface Entry {
  k: string
  t: number
  by: string
  del?: boolean
  v?: unknown
}

// key order must not change the hash: two devices build the same object in different orders
const stable = (x: unknown): string => {
  if (Array.isArray(x)) return '[' + x.map(stable).join(',') + ']'
  if (x && typeof x === 'object') {
    const o = x as Record<string, unknown>
    return (
      '{' +
      Object.keys(o)
        .filter((k) => o[k] !== undefined)
        .sort()
        .map((k) => JSON.stringify(k) + ':' + stable(o[k]))
        .join(',') +
      '}'
    )
  }
  return JSON.stringify(x) ?? 'null'
}

export function hash(x: unknown): string {
  const s = stable(x)
  let a = 0x811c9dc5
  for (let i = 0; i < s.length; i++) a = Math.imul(a ^ s.charCodeAt(i), 0x01000193)
  return (a >>> 0).toString(36) + '.' + s.length.toString(36)
}

const own = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k)

/**
 * Stamps the local edits made since the last call and returns their keys. Without earlier meta everything is
 * baseline (t = 0), so a first link keeps both sides. Only call with fully loaded items.
 */
export function track(
  meta: Meta | undefined,
  items: Items,
  by: string,
  now: number
): { meta: Meta; changed: string[] } {
  const next: Meta = { ...meta }
  const changed: string[] = []
  for (const [k, v] of Object.entries(items)) {
    const h = hash(v)
    const old = own(next, k) ? next[k] : undefined
    if (old && !old.del && old.h === h) continue
    next[k] = { t: meta ? Math.max(now, (old?.t ?? 0) + 1) : 0, by, h }
    changed.push(k)
  }
  for (const [k, old] of Object.entries(next)) {
    if (old.del || own(items, k)) continue
    next[k] = { t: Math.max(now, old.t + 1), by, h: '', del: true }
    changed.push(k)
  }
  return { meta: next, changed }
}

/** The versions to send: the given keys, or everything. */
export function entries(meta: Meta, items: Items, keys: string[] = Object.keys(meta)): Entry[] {
  return keys.map((k) => {
    const s = meta[k]
    return s.del ? { k, t: s.t, by: s.by, del: true } : { k, t: s.t, by: s.by, v: items[k] }
  })
}

/** Takes the incoming versions that are newer than ours. Call track() first so local edits are stamped. */
export function merge(
  meta: Meta,
  items: Items,
  incoming: Entry[]
): { meta: Meta; items: Items; changed: string[] } {
  const nextMeta: Meta = { ...meta }
  const nextItems: Items = { ...items }
  const changed: string[] = []
  for (const e of incoming) {
    if (!e || typeof e.k !== 'string' || e.k === '__proto__') continue
    if (!Number.isFinite(e.t) || typeof e.by !== 'string') continue
    if (!e.del && e.v === undefined) continue
    const old = own(nextMeta, e.k) ? nextMeta[e.k] : undefined
    if (old && (e.t < old.t || (e.t === old.t && e.by <= old.by))) continue
    const h = e.del ? '' : hash(e.v)
    nextMeta[e.k] = e.del ? { t: e.t, by: e.by, h, del: true } : { t: e.t, by: e.by, h }
    if (e.del) {
      if (!own(nextItems, e.k)) continue
      delete nextItems[e.k]
    } else {
      if (own(nextItems, e.k) && hash(nextItems[e.k]) === h) continue
      nextItems[e.k] = e.v
    }
    changed.push(e.k)
  }
  return { meta: nextMeta, items: nextItems, changed }
}
