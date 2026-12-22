// A Map that bounds itself, so no call site sweeps or caps by hand.
// - set() evicts the oldest entries past `max` (a Map keeps insertion order, so this is O(1) per call)
// - get() refreshes recency (LRU) and drops an entry whose ttl has passed
// - onEvict(key, value) runs for entries dropped by max or ttl (not for delete/clear/overwrite), so a value that
//   owns a resource (a socket, a timer) is released when it falls out
// No timers: all work happens inside get and set.
export class BoundedMap<K, V> {
  private readonly m = new Map<K, { v: V; at: number; ttl: number }>()

  constructor(
    private readonly max: number,
    private readonly ttlMs = Infinity,
    private readonly onEvict?: (key: K, value: V) => void
  ) {}

  get size(): number {
    return this.m.size
  }

  get(key: K): V | undefined {
    const e = this.m.get(key)
    if (!e) return undefined
    if (Date.now() - e.at >= e.ttl) {
      this.m.delete(key)
      this.onEvict?.(key, e.v)
      return undefined
    }
    this.m.delete(key)
    this.m.set(key, e)
    return e.v
  }

  /** `ttl` overrides the default lifetime of this one entry. */
  set(key: K, v: V, ttl: number = this.ttlMs): this {
    this.m.delete(key)
    this.m.set(key, { v, at: Date.now(), ttl })
    while (this.m.size > this.max) {
      const oldest = this.m.keys().next().value as K
      const e = this.m.get(oldest)
      this.m.delete(oldest)
      if (e) this.onEvict?.(oldest, e.v)
    }
    return this
  }

  delete(key: K): boolean {
    return this.m.delete(key)
  }

  clear(): void {
    this.m.clear()
  }

  /** A copy of the keys, so entries can be deleted while looping. */
  keys(): K[] {
    return [...this.m.keys()]
  }
}
