// Stop loss / target of a live broker account, read and written through the same AccountData shape as the demo account.
// A position's exits are the waiting opposite orders beyond / below its price; a changed level modifies the old order in place (cancel and re-send only when none exists or the broker cannot modify).
// A waiting order's exits follow it once it fills (exitLinks.ts).
import { exitModified, placeLive, setLiveOrderExits } from './trading'
import { linkExits, orderExits, setLinkExits } from './exitLinks'
import type { AccountData, OpenItem, PendingItem } from './accountTypes'

function exitsOf(p: OpenItem, pending: PendingItem[], broker: string): OpenItem {
  const held = linkExits(broker, p.sym)
  if (held) {
    // the app holds this position's stop loss and target: the lines come from the link, an edit updates the link
    return {
      ...p,
      sl: held.sl,
      tp: held.tp,
      setExits: async (c) => {
        setLinkExits(broker, p.sym, c)
      }
    }
  }
  const side = p.net > 0 ? 'BUY' : 'SELL'
  const opp = side === 'BUY' ? 'SELL' : 'BUY'
  const ref = p.ltp ?? p.avg
  let slOrder: PendingItem | undefined
  let tpOrder: PendingItem | undefined
  for (const o of pending) {
    if (o.sym !== p.sym || o.price === null || o.side !== opp) continue
    if (Number(o.text) > Math.abs(p.net) + 1e-6) continue
    if ((side === 'BUY') === o.price > ref) tpOrder ??= o
    else slOrder ??= o
  }
  const set = async (k: 'sl' | 'tp', v: number | undefined) => {
    const old = k === 'sl' ? slOrder : tpOrder
    if (!p.product) throw new Error('Product of this position is unknown')
    if (v !== undefined && (v > ref === (side === 'BUY')) !== (k === 'tp'))
      throw new Error('Level is on the wrong side of the price')
    // a changed level is modified in place: the position is never unprotected in between
    if (old && v !== undefined && old.modify) {
      await old.modify({ price: v, qty: Math.abs(p.net) })
      exitModified(p.sym, k, v)
      return
    }
    if (old) await old.cancel()
    if (v !== undefined)
      await placeLive(
        {
          sym: p.sym,
          side: opp,
          type: k === 'tp' ? 'LIMIT' : 'STOP',
          qty: Math.abs(p.net),
          price: v,
          product: p.product
        },
        ref
      )
  }
  return {
    ...p,
    sl: slOrder?.price ?? undefined,
    tp: tpOrder?.price ?? undefined,
    exitIds: [slOrder, tpOrder].filter((o): o is PendingItem => !!o).map((o) => o.id),
    setExits: async (c) => {
      if (c.sl !== slOrder?.price) await set('sl', c.sl)
      if (c.tp !== tpOrder?.price) await set('tp', c.tp)
    }
  }
}

// a waiting order whose levels the app holds shows them like an order that carries its own
function withLink(o: PendingItem, broker: string): PendingItem {
  const held = orderExits(broker, o.id)
  return held ? { ...o, sl: held.sl, tp: held.tp } : o
}

function orderWithExits(o: PendingItem): PendingItem {
  const modify = o.modify
  const product = o.product
  if (!modify || o.price === null || !o.side) return o
  const side = o.side
  return {
    ...o,
    modify: async (c) => {
      await modify({ price: c.price, qty: c.qty })
      if (('sl' in c || 'tp' in c) && !product) throw new Error('Product of this order is unknown')
      if (product && ('sl' in c || 'tp' in c))
        await setLiveOrderExits(o.id, {
          sym: o.sym,
          side,
          type: c.type ?? 'LIMIT',
          qty: c.qty,
          price: c.price,
          product,
          sl: c.sl,
          tp: c.tp
        })
    }
  }
}

/** The live account with stop loss / target on its positions and waiting orders, so the UI reads them like the demo account's. */
export function withExits(data: AccountData, broker: string): AccountData {
  return {
    ...data,
    open: data.open.map((p) => exitsOf(p, data.pending, broker)),
    pending: data.pending.map((o) => orderWithExits(withLink(o, broker)))
  }
}
