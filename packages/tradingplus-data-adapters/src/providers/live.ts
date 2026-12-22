import type { Bar } from '../types'
import { markTailPatch } from '../gaps'
import type { LiveUpdate } from './types'

// Shared by every provider's live stream: one reconnecting socket, and the merge of an update into the chart bars.

export interface SocketSpec {
  // asked again on every (re)connect, so a single-use URL works; a throw counts as a failed attempt
  url: () => string | Promise<string>
  // sends the subscription, when the URL does not already carry it
  hello?: (ws: WebSocket) => void
  // returns true when the frame carried data, which resets the backoff
  message: (data: string | ArrayBuffer) => boolean
  onState: (up: boolean) => void
}

/** Reconnects back off from 1 s to 30 s. Returns a function that closes the socket for good. */
export function openSocket(spec: SocketSpec): () => void {
  let sock: WebSocket | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let tries = 0
  let dead = false
  const retry = () => {
    if (!dead) timer = setTimeout(() => void open(), Math.min(30000, 1000 * 2 ** tries++))
  }
  const open = async () => {
    let s: WebSocket
    try {
      const url = await spec.url()
      if (dead) return
      s = new WebSocket(url)
    } catch {
      return retry()
    }
    sock = s
    s.binaryType = 'arraybuffer'
    s.onopen = () => {
      spec.hello?.(s)
      spec.onState(true)
    }
    s.onmessage = (e) => {
      try {
        if (spec.message(e.data as string | ArrayBuffer)) tries = 0
      } catch {
        // malformed frame: skip it
      }
    }
    s.onerror = () => s.close()
    s.onclose = () => {
      if (dead || sock !== s) return
      spec.onState(false)
      retry()
    }
  }
  void open()
  return () => {
    dead = true
    clearTimeout(timer)
    sock?.close()
    spec.onState(false)
  }
}

/**
 * Merges a live update into the bars of `step` seconds. Returns the new bars, 'resync' when candles are missing
 * (the caller fetches them), or null when the update is stale.
 */
export function applyUpdate(bars: Bar[], u: LiveUpdate, step: number): Bar[] | 'resync' | null {
  const last = bars[bars.length - 1]
  if (!last) return null
  if ('bar' in u) {
    if (u.bar.time < last.time) return null
    if (u.bar.time > last.time + step) return 'resync'
    if (u.bar.time !== last.time) return markTailPatch(bars, [...bars, u.bar])
    // one copy only: this runs on every live update of a long series
    const next = bars.slice()
    next[next.length - 1] = u.bar
    return markTailPatch(bars, next)
  }
  if (u.time < last.time) return null
  const k = Math.floor((u.time - last.time) / step)
  // a new session or a gap: only the provider knows the real bar times
  if (k > 1) return 'resync'
  const p = u.price
  if (k === 1) {
    const bar = { time: last.time + step, open: p, high: p, low: p, close: p, volume: 0 }
    return markTailPatch(bars, [...bars, bar])
  }
  const next = bars.slice()
  next[next.length - 1] = {
    ...last,
    high: Math.max(last.high, p),
    low: Math.min(last.low, p),
    close: p
  }
  return markTailPatch(bars, next)
}
