import { bus, keyedListeners } from './events'

// Synchronous small-settings store over localStorage: in-memory cache, change events, optional debounced writes,
// cross-tab liveness through the 'storage' event. Every access tolerates blocked or corrupt storage.

// Every key is stored in localStorage under this prefix; callers use the short name.
const NS = 'tradingplus.'

const mem = new Map<string, string | null>()
const pending = new Map<string, string | null>()
const timers = new Map<string, number>()
const listeners = keyedListeners()

function fail(key: string, error: unknown, op: 'read' | 'write'): void {
  bus.error.emit({ area: 'local', key, error, op })
}

function readRaw(key: string): string | null {
  if (mem.has(key)) return mem.get(key) ?? null
  let v: string | null = null
  try {
    v = localStorage.getItem(NS + key)
  } catch (e) {
    fail(key, e, 'read')
  }
  mem.set(key, v)
  return v
}

function writeNow(key: string, v: string | null): boolean {
  pending.delete(key)
  const t = timers.get(key)
  if (t !== undefined) {
    window.clearTimeout(t)
    timers.delete(key)
  }
  try {
    if (v === null) localStorage.removeItem(NS + key)
    else localStorage.setItem(NS + key, v)
    bus.saved.emit({ area: 'local', keys: [key] })
    return true
  } catch (e) {
    // storage full or blocked: the value stays in memory for this session
    fail(key, e, 'write')
    return false
  }
}

function setRaw(key: string, v: string | null, delay = 0): void {
  if (readRaw(key) === v) return
  mem.set(key, v)
  listeners.emit(key, 'self')
  bus.change.emit({ area: 'local', key, origin: 'self' })
  if (delay <= 0) {
    writeNow(key, v)
    return
  }
  pending.set(key, v)
  const old = timers.get(key)
  if (old !== undefined) window.clearTimeout(old)
  timers.set(
    key,
    window.setTimeout(() => {
      if (pending.has(key)) writeNow(key, pending.get(key) ?? null)
    }, delay)
  )
}

export const local = {
  /** Parsed JSON value; fallback when missing, corrupt or rejected by `valid`. */
  get<T>(key: string, fallback: T, valid?: (v: unknown) => boolean): T {
    const raw = readRaw(key)
    if (raw === null) return fallback
    try {
      const v: unknown = JSON.parse(raw)
      if (valid && !valid(v)) return fallback
      return v as T
    } catch {
      return fallback
    }
  },
  getRaw: (key: string): string | null => readRaw(key),
  /** Plain object (not an array); fallback when missing, corrupt or not an object. */
  getObject<T extends object, F = T>(key: string, fallback: F, valid?: (v: T) => boolean): T | F {
    const raw = readRaw(key)
    if (raw === null) return fallback
    try {
      const v: unknown = JSON.parse(raw)
      if (!v || typeof v !== 'object' || Array.isArray(v)) return fallback
      return valid && !valid(v as T) ? fallback : (v as T)
    } catch {
      return fallback
    }
  },
  /** Array; fallback when missing, corrupt or not an array. `valid` filters nothing: it accepts or rejects the whole list. */
  getArray<T, F = T[]>(key: string, fallback: F, valid?: (v: T[]) => boolean): T[] | F {
    const raw = readRaw(key)
    if (raw === null) return fallback
    try {
      const v: unknown = JSON.parse(raw)
      if (!Array.isArray(v)) return fallback
      return valid && !valid(v as T[]) ? fallback : (v as T[])
    } catch {
      return fallback
    }
  },
  getString: (key: string, fallback: string): string => readRaw(key) ?? fallback,
  getNumber(key: string, fallback: number, valid?: (n: number) => boolean): number {
    const raw = readRaw(key)
    if (raw === null || raw.trim() === '') return fallback
    const n = Number(raw)
    return Number.isFinite(n) && (!valid || valid(n)) ? n : fallback
  },
  getBool(key: string, fallback: boolean): boolean {
    const raw = readRaw(key)
    return raw === null ? fallback : raw === '1' || raw === 'true'
  },
  setObject: (key: string, value: object, delay = 0): void =>
    setRaw(key, JSON.stringify(value), delay),
  setArray: (key: string, value: unknown[], delay = 0): void =>
    setRaw(key, JSON.stringify(value), delay),
  setString: (key: string, value: string, delay = 0): void => setRaw(key, value, delay),
  setNumber: (key: string, value: number, delay = 0): void => setRaw(key, String(value), delay),
  setBool: (key: string, value: boolean, delay = 0): void => setRaw(key, value ? '1' : '0', delay),
  /** Stores JSON. `delay` (ms) coalesces rapid writes of the same key into the last one. */
  set(key: string, value: unknown, delay = 0): void {
    setRaw(key, JSON.stringify(value), delay)
  },
  setRaw: (key: string, value: string, delay = 0): void => setRaw(key, value, delay),
  remove: (key: string): void => setRaw(key, null),
  /** Calls fn after every change of the key (own writes and other tabs). Returns the unsubscribe function. */
  subscribe: (key: string, fn: (origin: 'self' | 'remote') => void): (() => void) =>
    listeners.add(key, fn),
  /** Writes every delayed value now. */
  flush(): void {
    for (const [k, v] of [...pending]) writeNow(k, v)
  },
  pendingCount: (): number => pending.size
}

/** sessionStorage: per-tab flags, no cache or events needed. */
export const session = {
  get(key: string): string | null {
    try {
      return sessionStorage.getItem(NS + key)
    } catch (e) {
      fail(key, e, 'read')
      return null
    }
  },
  set(key: string, value: string): boolean {
    try {
      sessionStorage.setItem(NS + key, value)
      return true
    } catch (e) {
      fail(key, e, 'write')
      return false
    }
  }
}

if (typeof window !== 'undefined') {
  // another tab wrote: refresh the cache and tell the subscribers
  window.addEventListener('storage', (e) => {
    if (e.storageArea !== localStorage) return
    if (e.key !== null && !e.key.startsWith(NS)) return
    const key = e.key === null ? null : e.key.slice(NS.length)
    if (key === null) {
      for (const k of [...mem.keys()]) {
        mem.delete(k)
        listeners.emit(k, 'remote')
        bus.change.emit({ area: 'local', key: k, origin: 'remote' })
      }
      return
    }
    mem.set(key, e.newValue)
    listeners.emit(key, 'remote')
    bus.change.emit({ area: 'local', key, origin: 'remote' })
  })
  window.addEventListener('pagehide', () => local.flush())
  window.addEventListener('beforeunload', () => local.flush())
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') local.flush()
  })
}
