import { useSyncExternalStore } from 'react'
import { checkProxy, onProxyStatus, proxyLost } from '@tradingplus/data-adapters'
import { Icon } from './Icon'

// One shared proxy probe for the rail button and the proxy window, so both show the same state and only one search
// runs at a time. An attempt is "connecting" (the Wi-Fi fills in a loop); after it fails a still countdown follows.
const AUTO_SECONDS = 3
// one loop of the Wi-Fi fill (styles.css), and the point in it where every bar is red
const LOOP_MS = 1500
const FULL_MS = 1350

export interface ProxyState {
  up: boolean | null
  left: number
  busy: boolean
}

let state: ProxyState = { up: null, left: AUTO_SECONDS, busy: false }
const subscribers = new Set<() => void>()
let timer = 0
let unlisten = () => {}

function update(patch: Partial<ProxyState>): void {
  state = { ...state, ...patch }
  for (const s of subscribers) s()
}

// the countdown starts only when an attempt has ended, however long its timeouts took
function finish(up: boolean): void {
  update({ up, busy: false, left: AUTO_SECONDS })
  window.clearInterval(timer)
  if (!up && subscribers.size) timer = window.setInterval(tick, 1000)
}

/** One search: REST ping, then the link socket on the address that answers. */
export function probeProxy(): void {
  if (state.busy) return
  window.clearInterval(timer)
  update({ busy: true })
  const started = Date.now()
  const failed = () => {
    // end the attempt at the next fully red moment (this also shows at least one whole loop)
    const elapsed = Date.now() - started
    const loops = Math.max(0, Math.ceil((elapsed - FULL_MS) / LOOP_MS))
    const rest = loops * LOOP_MS + FULL_MS - elapsed
    window.setTimeout(() => finish(state.up === true), rest)
  }
  void checkProxy().then((up) => (up ? finish(true) : failed()), failed)
}

function tick(): void {
  if (state.up === true) return
  if (state.left > 1) update({ left: state.left - 1 })
  else probeProxy()
}

function subscribe(fn: () => void): () => void {
  subscribers.add(fn)
  if (subscribers.size === 1) {
    unlisten = onProxyStatus(() => {
      if (!proxyLost()) return update({ up: true })
      update({ up: false })
      probeProxy()
    })
    probeProxy()
  }
  return () => {
    subscribers.delete(fn)
    if (subscribers.size) return
    window.clearInterval(timer)
    unlisten()
  }
}

export function useProxyState(): ProxyState {
  return useSyncExternalStore(subscribe, () => state)
}

/** The app's Lucide Wi-Fi icon: accent colour when connected, filling while connecting, all red during the countdown. */
export function ProxyIcon({ state: s, size }: { state: ProxyState; size: number }) {
  const up = s.up === true
  // gray is the base of the filling animation (and of the very first check); a failed attempt shows red
  const idle = s.up === false && !s.busy ? 'var(--color-down)' : 'var(--color-muted)'
  return (
    <Icon
      name="wifi"
      size={size}
      className={!up && s.busy ? 'proxy-searching shrink-0' : 'shrink-0'}
      style={{ color: up ? 'var(--color-accent)' : idle }}
    />
  )
}
