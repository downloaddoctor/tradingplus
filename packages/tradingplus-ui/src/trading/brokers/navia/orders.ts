import {
  naviaAccount,
  naviaOrderMargin,
  naviaPlaceOrder,
  naviaPositions
} from '@tradingplus/data-adapters'
import type { Ticket } from '../../trading'
import type { BrokerMargin } from '../registry'

/** Navia contract of a chart symbol: only NSE equity ('yahoo:RVNL.NS' = NSE 'RVNL-EQ'); BSE series suffixes vary. */
export function naviaTarget(sym: string): { exch: string; tsym: string } | null {
  const m = /^(?:navia:([A-Z0-9&_]+)-EQ(?::\d+)?)$/.exec(sym)
  return m ? { exch: 'NSE', tsym: m[1] + '-EQ' } : null
}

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
    prd: t.product === 'I' ? 'MIS' : 'CNC',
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
  return { required: r.ordermargin, available: r.AvailableMargin, charges: r.charges ?? 0 }
}

export async function placeNavia(t: Ticket, ltp: number): Promise<void> {
  const target = naviaTarget(t.sym)
  const a = naviaAccount()
  if (!target || !a) throw new Error('Open an NSE stock and log in to Navia to trade live')
  if (t.sl !== undefined || t.tp !== undefined)
    throw new Error('Navia orders here have no stop loss or target: send a plain order')
  const prd = t.product === 'I' ? 'MIS' : 'CNC'
  // an order that closes an open position of the same product is flagged like the web client does (IsSquareOff)
  const held = await naviaPositions().then(
    (p) => p.find((x) => x.tsym === target.tsym && x.prd === prd),
    () => undefined
  )
  const square =
    !!held &&
    held.netqty !== 0 &&
    held.netqty > 0 !== (t.side === 'BUY') &&
    t.qty <= Math.abs(held.netqty)
  // margin check before sending (a failed check does not block the order)
  if (!square) {
    const m = await naviaMargin(t, ltp)
    if (m && m.required > m.available)
      throw new Error('Not enough margin: needs ' + m.required + ', available ' + m.available)
  }
  const r = await naviaPlaceOrder({
    IsSquareOff: square,
    ...a,
    exch: target.exch,
    tsym: target.tsym,
    qty: t.qty,
    trantype: t.side === 'BUY' ? 'Buy' : 'Sell',
    prc: t.type === 'LIMIT' ? String(t.price) : '0',
    trgprc: t.type === 'STOP' ? String(t.price) : '0',
    prd: t.product === 'I' ? 'MIS' : 'CNC',
    prctyp: t.type === 'MARKET' ? 'MARKET' : t.type === 'LIMIT' ? 'LIMIT' : 'SL_M',
    segment: 'EQ',
    ext_remarks: 'External remarks'
  })
  if (r.Status && r.Status.toUpperCase() !== 'OK') throw new Error(r.Message ?? 'Order rejected')
}
