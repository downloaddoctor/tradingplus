import { hasCredential } from '../api'

// Order updates pushed by a broker, one shape for every broker: the broker only says how to start its feed (a socket of its
// own or the one it already holds for prices) and calls notify on each order change. The subscriber set, the credential
// check and the start / stop of the feed (first subscriber starts it, the last one stops it) live here.

/** Builds the `pushed` subscribe function of a broker. `start` opens the feed and returns its stop function. */
export function orderPush(
  id: string,
  start: (notify: () => void) => () => void
): (fn: () => void) => () => void {
  const fns = new Set<() => void>()
  let stop: (() => void) | null = null
  const notify = () => {
    for (const fn of [...fns]) fn()
  }
  return (fn) => {
    if (!hasCredential(id)) return () => undefined
    // own wrapper: two subscribers passing the same function stay two entries
    const own = () => fn()
    fns.add(own)
    stop ??= start(notify)
    return () => {
      fns.delete(own)
      if (fns.size > 0 || !stop) return
      const s = stop
      stop = null
      s()
    }
  }
}
