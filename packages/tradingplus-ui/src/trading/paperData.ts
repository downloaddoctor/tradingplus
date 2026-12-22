import { nameOf } from './format'
import type { Order } from './orders'
import { openLotsOf } from './positions'
import { placePaper, useTrading } from './trading'
import { useQuotes } from './accountTypes'
import type { AccountData } from './accountTypes'

// Demo (paper) account: the shape of AccountData from the paper engine state

const levels = (sl?: number, tp?: number) =>
  [sl === undefined ? '' : 'SL ' + sl, tp === undefined ? '' : 'TP ' + tp]
    .filter(Boolean)
    .join('  ')

export function usePaperData(): AccountData {
  const paper = useTrading((s) => s.paper)
  const update = useTrading((s) => s.update)
  const q = useQuotes([...Object.keys(paper.positions), ...paper.orders.map((o) => o.sym)])
  const orders: Order[] = []
  ;(paper.marks ?? []).forEach((m, i) => {
    // marks saved before qty/price were recorded cannot be listed
    if (m.qty === undefined || m.price === undefined) return
    orders.push({
      id: 'paper|' + i,
      sym: m.sym,
      side: m.side,
      qty: m.qty,
      price: m.price,
      time: m.time
    })
  })
  const lots = openLotsOf(orders)

  return {
    open: Object.entries(paper.positions).map(([sym, p]) => {
      const list = lots.get(sym) ?? []
      return {
        sym,
        name: nameOf(sym),
        net: p.qty,
        avg: p.avg,
        ltp: q[sym] ?? null,
        mult: 1,
        time: list[0]?.time ?? p.time ?? 0,
        list,
        note: levels(p.sl, p.tp)
      }
    }),
    pending: paper.orders.map((o) => ({
      id: o.id,
      sym: o.sym,
      name: nameOf(o.sym),
      side: o.side,
      text: (o.type === 'LIMIT' ? 'Limit ' : 'Stop ') + o.qty,
      price: o.price,
      ltp: q[o.sym] ?? null,
      detail: levels(o.sl, o.tp),
      cancel: () => update((s) => ({ ...s, orders: s.orders.filter((x) => x.id !== o.id) }))
    })),
    closed: (paper.closed ?? []).map((c) => ({
      ...c,
      name: nameOf(c.sym),
      entryTime: c.entryTime ?? null
    })),
    orders,
    realized: paper.realized,
    loading: false,
    error: '',
    empty: 'No paper trades yet. Press Trade to place one.',
    closeNow: (item) => {
      if (item.ltp === null) return
      placePaper(
        {
          sym: item.sym,
          side: item.net > 0 ? 'SELL' : 'BUY',
          type: 'MARKET',
          qty: Math.abs(item.net),
          product: 'I'
        },
        item.ltp
      )
    }
  }
}
