// Tiny typed event bus for the data layer. Handlers never break each other.

type Area = 'local' | 'session' | 'idb' | 'opfs'

export interface DataChange {
  area: Area
  key: string
  // self = written by this tab, remote = another tab changed it
  origin: 'self' | 'remote'
}
export interface DataSaved {
  area: Area
  keys: string[]
}
export interface DataError {
  area: Area
  key?: string
  error: unknown
  op: 'read' | 'write'
}

type Handler<A> = (arg: A) => void

function channel<A>() {
  const set = new Set<Handler<A>>()
  return {
    on(h: Handler<A>): () => void {
      set.add(h)
      return () => {
        set.delete(h)
      }
    },
    emit(arg: A): void {
      for (const h of [...set]) {
        try {
          h(arg)
        } catch (e) {
          console.error('data event handler failed:', e)
        }
      }
    }
  }
}

/** change = a value changed (after the in-memory update, before it reaches disk); saved = it reached disk; error = a read or write failed. */
export const bus = {
  change: channel<DataChange>(),
  saved: channel<DataSaved>(),
  error: channel<DataError>()
}

/** Per-key subscriber registry shared by the stores. */
export function keyedListeners() {
  const map = new Map<string, Set<(origin: 'self' | 'remote') => void>>()
  return {
    add(key: string, fn: (origin: 'self' | 'remote') => void): () => void {
      let s = map.get(key)
      if (!s) map.set(key, (s = new Set()))
      s.add(fn)
      return () => {
        s.delete(fn)
        if (s.size === 0) map.delete(key)
      }
    },
    emit(key: string, origin: 'self' | 'remote'): void {
      const s = map.get(key)
      if (!s) return
      for (const fn of [...s]) {
        try {
          fn(origin)
        } catch (e) {
          console.error('data subscriber failed:', e)
        }
      }
    }
  }
}
