import { getSocket, setRest, setSocket } from './syncTransport'

// Connection to the hub: WebSocket first, server-sent events plus POST as the fallback, with backoff and
// parking while another tab of this browser holds the connection.

export interface ConnectHooks {
  // the '?id=...' part of the connect address
  query: () => string
  // a connection is up (first load, or again after the server restarted)
  opened: () => void
  event: (ev: string, data: unknown) => void
  status: (patch: { online?: boolean; elsewhere?: boolean; hub?: boolean }) => void
  // true while parked because another tab holds the connection
  parked: () => boolean
}

const LOCAL_HUBS = ['localhost:24730', 'localhost:24731']

export function connectHub(hooks: ConnectHooks): void {
  let delay = 1000
  const opened = () => {
    delay = 1000
    hooks.opened()
  }
  const retry = () => {
    window.setTimeout(connect, delay)
    delay = Math.min(delay * 2, 30000)
  }
  // replaced by another tab: stay idle (retrying would kick that tab out again) until this one is focused
  const park = () => hooks.status({ online: false, elsewhere: true })
  const resume = () => {
    if (document.visibilityState !== 'visible' || !hooks.parked()) return
    hooks.status({ elsewhere: false })
    connect()
  }
  window.addEventListener('focus', resume)
  document.addEventListener('visibilitychange', resume)

  // REST fallback (server-sent events down, POST up) for networks that block WebSockets
  const fallback = () => {
    if (typeof EventSource === 'undefined') return void retry()
    const es = new EventSource('/sync/events' + hooks.query())
    es.onopen = () => {
      setRest(true)
      opened()
    }
    es.addEventListener('replaced', () => {
      setRest(false)
      es.close()
      park()
    })
    es.onerror = () => {
      setRest(false)
      hooks.status({ online: false })
      // no hub on this server (static host): stop retrying
      if (es.readyState === EventSource.CLOSED) {
        hooks.status({ hub: false })
        // a hosted page has no hub of its own: from now on only the offline server on this device is tried,
        // so it is picked up whenever it starts
        if (!onLocal) {
          targets = LOCAL_HUBS
          at = 0
          window.setTimeout(connect, 5000)
        }
        return
      }
      // lost connection: start over, WebSocket first
      es.close()
      retry()
    }
    for (const ev of ['peers', 'msg'])
      es.addEventListener(ev, (e) => {
        try {
          hooks.event(ev, JSON.parse((e as MessageEvent<string>).data))
        } catch {
          // malformed message: ignored
        }
      })
  }

  // this page's own host first; a page from a static host (the live website) has no hub, so the offline server
  // on this device (tradingplus-proxy.cjs, ports 24730 / 24731) is tried next. A browser lets an https page open ws://localhost.
  const own = window.location.host
  const onLocal = /^(localhost|127\.|\[::1\])/.test(window.location.hostname)
  let targets = onLocal ? [own] : [own, ...LOCAL_HUBS]
  let at = 0
  const connect = () => {
    const host = targets[at]
    const scheme = host !== own || window.location.protocol !== 'https:' ? 'ws://' : 'wss://'
    let ws: WebSocket
    try {
      ws = new WebSocket(scheme + host + '/sync/ws' + hooks.query())
    } catch {
      // blocked (an https page may not open ws:// to a network address)
      if (at < targets.length - 1) {
        at++
        return connect()
      }
      at = 0
      hooks.status({ online: false })
      return retry()
    }
    let up = false
    const limit = window.setTimeout(() => ws.close(), 4000)
    ws.onopen = () => {
      up = true
      window.clearTimeout(limit)
      setSocket(ws)
      opened()
    }
    ws.onmessage = (e: MessageEvent<string>) => {
      try {
        const m = JSON.parse(e.data) as { ev: string; data: unknown }
        hooks.event(m.ev, m.data)
      } catch {
        // malformed message: ignored
      }
    }
    ws.onclose = (e) => {
      window.clearTimeout(limit)
      if (getSocket() === ws) setSocket(null)
      if (e.code === 4001) return park()
      if (!up) {
        if (at < targets.length - 1) {
          at++
          return connect()
        }
        at = 0
        // only the offline server is left to try: wait and look for it again
        if (targets[0] !== own) return retry()
        return fallback()
      }
      hooks.status({ online: false })
      retry()
    }
  }
  connect()
}
