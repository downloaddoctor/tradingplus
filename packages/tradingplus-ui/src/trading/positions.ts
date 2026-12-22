import type { Order } from './orders'

export interface Pos {
  sym: string
  buys: number
  sells: number
  // signed open quantity (negative = short)
  net: number
  // average price of the remaining FIFO lots
  avg: number
  realized: number
}

const EPS = 1e-6

export const yahooId = (sym: string): string => 'yahoo:' + sym + (/^\d+$/.test(sym) ? '.BO' : '.NS')

export interface Trade {
  id: string
  sym: string
  // side of the entry
  side: 'BUY' | 'SELL'
  qty: number
  entry: number
  exit: number
  pnl: number
  entryTime: number
  time: number
  entryOrder: Order
  exitOrder: Order
}

/** Closed trades: each closing order paired FIFO with the lots it closes (entry = weighted average of those lots), so buy and sell show as one trade. */
export function tradesOf(orders: Order[]): Trade[] {
  const by = new Map<string, Order[]>()
  for (const o of orders) {
    const a = by.get(o.sym)
    if (a) a.push(o)
    else by.set(o.sym, [o])
  }
  const out: Trade[] = []
  by.forEach((list) => {
    list.sort((a, b) => a.time - b.time)
    const lots: { qty: number; price: number; dir: number; o: Order }[] = []
    for (const o of list) {
      const dir = o.side === 'BUY' ? 1 : -1
      let rem = o.qty
      let q = 0
      let cost = 0
      let pnl = 0
      let first: Order | null = null
      let side: 'BUY' | 'SELL' = 'BUY'
      while (rem > EPS && lots.length && lots[0].dir !== dir) {
        const l = lots[0]
        const m = Math.min(rem, l.qty)
        if (!first) {
          first = l.o
          side = l.dir > 0 ? 'BUY' : 'SELL'
        }
        q += m
        cost += m * l.price
        pnl += (dir < 0 ? o.price - l.price : l.price - o.price) * m
        l.qty -= m
        rem -= m
        if (l.qty <= EPS) lots.shift()
      }
      if (first)
        out.push({
          id: o.id,
          sym: o.sym,
          side,
          qty: q,
          entry: cost / q,
          exit: o.price,
          pnl,
          entryTime: first.time,
          time: o.time,
          entryOrder: first,
          exitOrder: o
        })
      if (rem > EPS) lots.push({ qty: rem, price: o.price, dir, o })
    }
  })
  return out
}

/** The executions still open per symbol (FIFO lots left after closing orders), newest first; qty = the part still open. */
export function openLotsOf(orders: Order[]): Map<string, Order[]> {
  const by = new Map<string, Order[]>()
  for (const o of orders) {
    const a = by.get(o.sym)
    if (a) a.push(o)
    else by.set(o.sym, [o])
  }
  const out = new Map<string, Order[]>()
  by.forEach((list, sym) => {
    list.sort((a, b) => a.time - b.time)
    const lots: { qty: number; dir: number; o: Order }[] = []
    for (const o of list) {
      const dir = o.side === 'BUY' ? 1 : -1
      let rem = o.qty
      while (rem > EPS && lots.length && lots[0].dir !== dir) {
        const m = Math.min(rem, lots[0].qty)
        lots[0].qty -= m
        rem -= m
        if (lots[0].qty <= EPS) lots.shift()
      }
      if (rem > EPS) lots.push({ qty: rem, dir, o })
    }
    out.set(
      sym,
      lots.map((l) => ({ ...l.o, qty: l.qty })).sort((a, b) => b.time - a.time)
    )
  })
  return out
}

/** FIFO positions per symbol from broker orders. */
export function positionsOf(orders: Order[]): Map<string, Pos> {
  const by = new Map<string, Order[]>()
  for (const o of orders) {
    const a = by.get(o.sym)
    if (a) a.push(o)
    else by.set(o.sym, [o])
  }
  const out = new Map<string, Pos>()
  by.forEach((list, sym) => {
    list.sort((a, b) => a.time - b.time)
    const lots: { qty: number; price: number; dir: number }[] = []
    let realized = 0
    let buys = 0
    let sells = 0
    for (const o of list) {
      const dir = o.side === 'BUY' ? 1 : -1
      if (dir > 0) buys++
      else sells++
      let rem = o.qty
      while (rem > EPS && lots.length && lots[0].dir !== dir) {
        const l = lots[0]
        const m = Math.min(rem, l.qty)
        realized += (dir < 0 ? o.price - l.price : l.price - o.price) * m
        l.qty -= m
        rem -= m
        if (l.qty <= EPS) lots.shift()
      }
      if (rem > EPS) lots.push({ qty: rem, price: o.price, dir })
    }
    const qty = lots.reduce((a, l) => a + l.qty, 0)
    const cost = lots.reduce((a, l) => a + l.qty * l.price, 0)
    const net = lots.reduce((a, l) => a + l.dir * l.qty, 0)
    out.set(sym, { sym, buys, sells, net, avg: qty > EPS ? cost / qty : 0, realized })
  })
  return out
}
