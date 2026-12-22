import { bus, keyedListeners } from './events'

// Async store over IndexedDB (database 'tradingplus', object store 'kv'): one cached connection, writes coalesced per key
// (last value wins) and batched into one transaction, read-your-writes while a write is pending, change events,
// cross-tab liveness through BroadcastChannel, flush when the page is hidden.

const DB_NAME = 'tradingplus'
const STORE = 'kv'

interface Pending {
  value: unknown
  waiters: Array<(ok: boolean) => void>
}

const pending = new Map<string, Pending>()
const listeners = keyedListeners()
let dbp: Promise<IDBDatabase> | null = null
let timer: number | undefined
let timerAt = Infinity
let inflight: Promise<void> = Promise.resolve()

const chan: BroadcastChannel | null =
  typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('tradingplus-data')

function db(): Promise<IDBDatabase> {
  if (dbp) return dbp
  dbp = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE)
    }
    req.onsuccess = () => {
      const d = req.result
      // another tab upgrades or the browser drops the connection: reopen on next use
      d.onversionchange = () => {
        d.close()
        dbp = null
      }
      d.onclose = () => {
        dbp = null
      }
      resolve(d)
    }
    req.onerror = () => reject(req.error)
  }).catch((e) => {
    dbp = null
    throw e
  })
  return dbp
}

function runFlush(): Promise<void> {
  if (timer !== undefined) {
    window.clearTimeout(timer)
    timer = undefined
    timerAt = Infinity
  }
  const batch = [...pending]
  if (batch.length === 0) return inflight
  for (const [k, p] of batch) if (pending.get(k) === p) pending.delete(k)
  inflight = inflight.then(async () => {
    try {
      const d = await db()
      await new Promise<void>((resolve, reject) => {
        const tx = d.transaction(STORE, 'readwrite')
        const os = tx.objectStore(STORE)
        for (const [k, p] of batch) {
          if (p.value === undefined) os.delete(k)
          else os.put(p.value, k)
        }
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => reject(tx.error)
      })
      const keys = batch.map(([k]) => k)
      for (const [, p] of batch) p.waiters.forEach((w) => w(true))
      bus.saved.emit({ area: 'idb', keys })
      chan?.postMessage({ keys })
    } catch (error) {
      // storage unavailable or full: keep running without persistence
      for (const [, p] of batch) p.waiters.forEach((w) => w(false))
      bus.error.emit({ area: 'idb', key: batch.map(([k]) => k).join(','), error, op: 'write' })
    }
  })
  return inflight
}

function schedule(delay: number): void {
  if (delay <= 0) {
    // same-tick writes share one transaction
    if (timerAt > 0) {
      if (timer !== undefined) window.clearTimeout(timer)
      timerAt = 0
      timer = window.setTimeout(() => void runFlush(), 0)
    }
    return
  }
  const at = Date.now() + delay
  if (at >= timerAt) return
  if (timer !== undefined) window.clearTimeout(timer)
  timerAt = at
  timer = window.setTimeout(() => void runFlush(), delay)
}

export const kv = {
  /** Stored value, or fallback when missing or storage is unavailable. A write still pending is returned first. */
  async load<T>(key: string, fallback: T): Promise<T> {
    const p = pending.get(key)
    if (p) return p.value === undefined ? fallback : (p.value as T)
    try {
      const d = await db()
      const v = await new Promise<unknown>((resolve, reject) => {
        const req = d.transaction(STORE, 'readonly').objectStore(STORE).get(key)
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
      const again = pending.get(key)
      if (again) return again.value === undefined ? fallback : (again.value as T)
      return v === undefined ? fallback : (v as T)
    } catch (error) {
      bus.error.emit({ area: 'idb', key, error, op: 'read' })
      return fallback
    }
  },
  /** Stores the value (undefined deletes). Resolves false when it could not be stored.
   * `delay` (ms) coalesces rapid writes of one key into the last one; 0 = this tick. */
  save(key: string, value: unknown, delay = 0): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const old = pending.get(key)
      const waiters = old ? old.waiters : []
      waiters.push(resolve)
      pending.set(key, { value, waiters })
      listeners.emit(key, 'self')
      bus.change.emit({ area: 'idb', key, origin: 'self' })
      schedule(delay)
    })
  },
  /** Calls fn after every change of the key (own writes and other tabs). */
  subscribe: (key: string, fn: (origin: 'self' | 'remote') => void): (() => void) =>
    listeners.add(key, fn),
  /** Writes everything pending now and waits for it. */
  flush: (): Promise<void> => runFlush(),
  pendingCount: (): number => pending.size
}

if (typeof window !== 'undefined') {
  const flush = () => void runFlush()
  window.addEventListener('pagehide', flush)
  window.addEventListener('beforeunload', flush)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush()
  })
  chan?.addEventListener('message', (e: MessageEvent<{ keys?: string[] }>) => {
    for (const k of e.data?.keys ?? []) {
      listeners.emit(k, 'remote')
      bus.change.emit({ area: 'idb', key: k, origin: 'remote' })
    }
  })
}
