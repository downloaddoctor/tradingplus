import {
  naviaAccount,
  naviaCall,
  naviaCancelOrder,
  naviaOrderMargin,
  naviaPlaceOrder,
  naviaPositions
} from '@tradingplus/data-adapters'
import type { Ticket } from '../../trading'
import type { BrokerMargin, EmulatedExits } from '../registry'

/** Navia contract of a chart symbol: only NSE equity ('yahoo:RVNL.NS' = NSE 'RVNL-EQ'); BSE series suffixes vary. */
export function naviaTarget(sym: string): { exch: string; tsym: string } | null {
  const m = /^(?:navia:([A-Z0-9&_]+)-EQ(?::\d+)?)$/.exec(sym)
  return m ? { exch: 'NSE', tsym: m[1] + '-EQ' } : null
}

const productOf = (t: Ticket): string => (t.product === 'I' ? 'MIS' : 'CNC')

/** Margin Navia asks for this ticket, the margin available and the charges (GetOrderMargin); null when it cannot be asked. */
export async function naviaMargin(t: Ticket, ltp: number): Promise<BrokerMargin | null> {
  const target = naviaTarget(t.sym)
  const a = naviaAccount()
  if (!target || !a) return null
  const r = await naviaOrderMargin({
    ...a,
    exch: target.exch,
    tsym: target.tsym,
    qty: String(t.qty),
    trantype: t.side === 'BUY' ? 'Buy' : 'Sell',
    prc: t.type === 'LIMIT' || t.type === 'STOP' ? Number(t.price) : ltp,
    prd: productOf(t),
    prctyp: 'Limit'
  }).then(
    (x) =>
      x.ResponceDataObject as unknown as {
        ordermargin?: number
        AvailableMargin?: number
        charges?: number
      } | null,
    () => null
  )
  if (!r || r.ordermargin === undefined || r.AvailableMargin === undefined) return null
  const value = t.qty * (t.type === 'LIMIT' || t.type === 'STOP' ? Number(t.price) : ltp)
  return {
    required: r.ordermargin,
    available: r.AvailableMargin,
    charges: r.charges ?? 0,
    leverage: r.ordermargin > 0 && value > 0 ? value / r.ordermargin : undefined
  }
}

/** True when the order closes an open position of the same product (flagged like the web client does: IsSquareOff). */
async function closesPosition(t: Ticket, tsym: string): Promise<boolean> {
  const prd = productOf(t)
  const held = await naviaPositions().then(
    (p) => p.find((x) => x.tsym === tsym && x.prd === prd),
    () => undefined
  )
  return (
    !!held &&
    held.netqty !== 0 &&
    held.netqty > 0 !== (t.side === 'BUY') &&
    t.qty <= Math.abs(held.netqty)
  )
}

// The PlaceOrder reply carries no order number (API Collection: request_time, status, Message only), so an order is named by what
// identifies it among the working ones and found again in the order status list when it must be cancelled.
const nameOf = (tsym: string, t: Ticket): string =>
  [tsym, t.side, t.type, t.type === 'MARKET' ? 0 : t.price, t.qty].join('|')

/** Sends one plain order once (no stop loss or target) and returns its name. */
async function sendNavia(t: Ticket, square: boolean): Promise<string> {
  const target = naviaTarget(t.sym)
  const a = naviaAccount()
  // a unique remark names this order: the price and quantity in its name change on a modify, the remark does not
  const tag = 'tp' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5)
  if (!target || !a) throw new Error('Open an NSE stock and log in to Navia to trade live')
  if (t.sl !== undefined || t.tp !== undefined)
    throw new Error('Navia orders here have no stop loss or target: send a plain order')
  const r = await naviaPlaceOrder({
    IsSquareOff: square,
    ...a,
    exch: target.exch,
    tsym: target.tsym,
    qty: t.qty,
    trantype: t.side === 'BUY' ? 'Buy' : 'Sell',
    prc: t.type === 'LIMIT' ? String(t.price) : '0',
    trgprc: t.type === 'STOP' ? String(t.price) : '0',
    prd: productOf(t),
    prctyp: t.type === 'MARKET' ? 'MARKET' : t.type === 'LIMIT' ? 'LIMIT' : 'SL_M',
    segment: 'EQ',
    ext_remarks: 'External remarks',
    remarks: tag
  })
  if (r.Status?.toUpperCase() !== 'OK') throw new Error(r.Message ?? 'Order not confirmed by Navia')
  return nameOf(target.tsym, t) + '|' + tag
}

export async function placeNavia(t: Ticket, ltp: number): Promise<void> {
  const target = naviaTarget(t.sym)
  if (!target || !naviaAccount())
    throw new Error('Open an NSE stock and log in to Navia to trade live')
  if (t.sl !== undefined || t.tp !== undefined)
    throw new Error('Navia orders here have no stop loss or target: send a plain order')
  const square = await closesPosition(t, target.tsym)
  // margin check before sending (a failed check does not block the order)
  if (!square) {
    const m = await naviaMargin(t, ltp)
    if (m && m.required > m.available)
      throw new Error('Not enough margin: needs ' + m.required + ', available ' + m.available)
  }
  await sendNavia(t, square)
}

interface StatusRow {
  remarks?: string
  tsym?: string
  trantype?: string
  qty?: number
  prc?: number
  trgprc?: number
  ordno?: string
  cl_ord_id?: string
  status?: string
}

// GetLastOrderStatus code of an order that waits at the exchange
const isWorking = (status: string | undefined): boolean => status === '1111' || status === '1113'

/** Stop loss and target held by the app: the position book tells when the entry filled and when the position is flat. */
export const naviaEmulated: EmulatedExits = {
  moved: (id, price) => {
    const p = id.split('|')
    p[3] = String(price)
    return p.join('|')
  },
  netQty: async (t) => {
    const target = naviaTarget(t.sym)
    if (!target) return null
    try {
      const prd = productOf(t)
      return (await naviaPositions())
        .filter((x) => x.tsym === target.tsym && x.prd === prd)
        .reduce((s, x) => s + (x.netqty || 0), 0)
    } catch {
      return null
    }
  },
  send: async (t) => {
    const target = naviaTarget(t.sym)
    return sendNavia(t, target ? await closesPosition(t, target.tsym) : false)
  },
  cancel: async (id) => {
    const [tsym, side, type, price, qty, tag] = id.split('|')
    const a = naviaAccount()
    if (!a) throw new Error('Navia not logged in')
    const r = await naviaCall<{
      Status?: string
      Message?: string
      ResponceDataObject?: { AllOrders?: StatusRow[] } | null
    }>('GetLastOrderStatus', { ...a, prd: '', status: 'ORDER' })
    if (r.Status && r.Status.toUpperCase() !== 'OK') throw new Error(r.Message ?? 'Navia error')
    const want = Number(price)
    const all = r.ResponceDataObject?.AllOrders ?? []
    // the remark finds the order even after a modify moved its price; the name is the fallback when the book does not return it
    const tagged = tag ? all.find((x) => isWorking(x.status) && x.remarks === tag) : undefined
    const o =
      tagged ??
      all.find(
        (x) =>
          isWorking(x.status) &&
          x.tsym === tsym &&
          x.trantype?.toUpperCase() === (side === 'BUY' ? 'BUY' : 'SELL') &&
          x.qty === Number(qty) &&
          (type === 'MARKET' || (type === 'STOP' ? x.trgprc : x.prc) === want)
      )
    // no working order of that name: it filled or was cancelled already, nothing to cancel
    if (!o?.ordno) return
    await naviaCancelOrder({ ...a, ordno: o.ordno, cl_ord_id: o.cl_ord_id ?? '' })
  }
}
