import { getCredential, wsTarget } from '../../api'
import { openSocket } from '../../providers/live'
import { orderPush } from '../../providers/orderPush'

// Order updates of the Navia web client (HAR temp/live-order-status.har): wss://naviaapt.navia.co.in:9004/?AuthToken=<token>.
// The client sends the text 'My Ping' every 15 s and the server answers 'Pong'. Each order event is one JSON frame
// {MessgaeType, DataTypeFullName: 'NTT.CoreDataModel.OrderInfo', JsonData: '<order row as a string>'}; status 0000 received,
// 1111 working, 1113 modified, 1115 cancelled. Any such frame tells the app that an order of the account changed.
const URL = 'wss://naviaapt.navia.co.in:9004/'
const PING_MS = 15000

/** Calls fn whenever an order of the logged in Navia account changes (pushed by the exchange feed); returns the unsubscribe function. */
export const onNaviaOrder = orderPush('navia', (notify) => {
  let socket: WebSocket | null = null
  const beat = setInterval(() => {
    if (socket && socket.readyState === 1) socket.send('My Ping')
  }, PING_MS)
  const close = openSocket({
    url: () =>
      wsTarget('navia', URL + '?AuthToken=' + encodeURIComponent(getCredential('navia') ?? '')),
    hello: (s) => {
      socket = s
    },
    message: (data) => {
      const d = String(data)
      if (d[0] !== '{') return false
      const m = JSON.parse(d) as { DataTypeFullName?: string }
      if (!/OrderInfo$/.test(m.DataTypeFullName ?? '')) return false
      notify()
      return true
    },
    onState: (up) => {
      if (!up) socket = null
    }
  })
  return () => {
    clearInterval(beat)
    socket = null
    close()
  }
})
