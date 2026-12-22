import { nameOf } from './format'
import { useLtp } from './ltp'
import { useOrders } from './ordersStore'
import { openLotsOf, positionsOf, tradesOf } from './positions'
import { adjustOrders, useSplitsFor } from './splits'
import { EPS } from './accountTypes'
import type { AccountData } from './accountTypes'

// Imported broker reports: the shape of AccountData from the orders store

export function useImportedData(): AccountData {
  const raw = useOrders((s) => s.orders)
  const addManual = useOrders((s) => s.addManual)
  const removeOrder = useOrders((s) => s.removeOrder)
  const splits = useSplitsFor([...new Set(raw.map((o) => o.sym))].sort())
  const orders = adjustOrders(raw, splits)
  const all = [...positionsOf(orders).values()]
  const held = all.filter((p) => Math.abs(p.net) > EPS)
  const ltp = useLtp(held.map((p) => p.sym).sort())
  const lots = openLotsOf(orders)

  return {
    open: held.map((p) => {
      const list = lots.get(p.sym) ?? []
      return {
        sym: p.sym,
        name: nameOf(p.sym),
        net: p.net,
        avg: p.avg,
        ltp: ltp[p.sym] ?? null,
        mult: 1,
        time: list[0]?.time ?? 0,
        list
      }
    }),
    pending: [],
    closed: tradesOf(orders).map((t) => ({ ...t, name: nameOf(t.sym) })),
    orders,
    realized: all.reduce((a, p) => a + p.realized, 0),
    loading: false,
    error: '',
    empty: 'No orders. Use Switch account → Import orders to add a broker report.',
    closeAt: (item, price) =>
      addManual({
        id: 'manual|' + item.sym + '|' + Date.now(),
        sym: item.sym,
        side: item.net > 0 ? 'SELL' : 'BUY',
        qty: Math.abs(item.net),
        price,
        time: Math.floor(Date.now() / 1000),
        manual: true,
        src: item.list[0]?.src
      }),
    removeOrder
  }
}
