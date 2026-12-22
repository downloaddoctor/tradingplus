import { PROXY_SETUP_EVENT } from './ProxySetup'
import { ProxyIcon, probeProxy, useProxyState } from './ProxyStatus'

// Proxy status at the bottom of the right rail: an accent-coloured Wi-Fi mark while the proxy link (WebSocket) is open, a red
// searching one while it is not. Click opens the proxy window.
export function ProxyDot() {
  const state = useProxyState()
  const title = state.up
    ? 'Proxy connected: market data is flowing (click for details)'
    : 'Proxy not connected: no new market data (click to set it up)'
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={() => {
        window.dispatchEvent(new Event(PROXY_SETUP_EVENT))
        probeProxy()
      }}
      className="icon-btn h-9 w-9 transition-colors"
    >
      <ProxyIcon state={state} size={20} />
    </button>
  )
}
