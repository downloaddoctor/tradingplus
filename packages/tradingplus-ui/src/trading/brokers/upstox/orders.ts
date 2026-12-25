import { upstoxCall, upstoxModifyOrder, upstoxPlaceOrder } from '@tradingplus/data-adapters'
import { ordersChanged } from '../../shared'
import type { Ticket } from '../../trading'
import type { BrokerMargin, LiveRow } from '../registry'

/** Instrument key when this chart symbol can be traded on Upstox, else null. */
export function upstoxKey(sym: string): string | null {
  if (!sym.startsWith('upstox:')) return null
  const key = sym.slice(7)
  return key.split('|')[0].endsWith('_INDEX') ? null : key
}

/** Margin and charges Upstox quotes for this ticket (charges/margin + charges/brokerage), the available margin from funds; null when it cannot be asked. */
export async function upstoxMargin(t: Ticket, ltp: number): Promise<BrokerMargin | null> {
  const key = upstoxKey(t.sym)
  if (!key) return null
  const price = t.type === 'LIMIT' || t.type === 'STOP' ? Number(t.price) : ltp
  try {
    const [m, b, f] = await Promise.all([
      upstoxCall<{ data?: { required_margin?: number; final_margin?: number } }>('margin', {
        body: {
          instruments: [
            {
              instrument_key: key,
              quantity: t.qty,
              transaction_type: t.side,
              product: t.product
            }
          ]
        }
      }),
      upstoxCall<{ data?: { charges?: { total?: number } } }>('brokerage', {
        query: {
          instrument_token: key,
          quantity: t.qty,
          product: t.product,
          transaction_type: t.side,
          price
        }
      }).catch(() => null),
      upstoxCall<{ data?: Record<string, unknown> & { equity?: { available_margin?: number } } }>(
        'funds'
      )
    ])
    const required = m.data?.final_margin ?? m.data?.required_margin
    const d = f.data ?? {}
    const available = d.available_margin ?? d.equity?.available_margin
    if (required === undefined || available === undefined) return null
    const value = t.qty * price
    return {
      required: Number(required),
      available: Number(available),
      charges: Number(b?.data?.charges?.total ?? 0),
      leverage: Number(required) > 0 && value > 0 ? value / Number(required) : undefined
    }
  } catch {
    return null
  }
}

/** True when the order reduces an open position of the same instrument and product: it frees margin, so it is never blocked by the margin check. */
async function closesPosition(t: Ticket): Promise<boolean> {
  const key = upstoxKey(t.sym)
  if (!key) return false
  try {
    const r = await upstoxCall<{
      data?: Array<{ instrument_token: string; quantity: number; product?: string }>
    }>('positions')
    const held = (r.data ?? []).find((p) => p.instrument_token === key && p.product === t.product)
    return (
      !!held &&
      held.quantity !== 0 &&
      held.quantity > 0 !== (t.side === 'BUY') &&
      t.qty <= Math.abs(held.quantity)
    )
  } catch {
    return false
  }
}

export async function placeUpstox(t: Ticket, ltp: number): Promise<void> {
  // same pre-check as Navia: a failed margin read does not block the order
  const m = (await closesPosition(t)) ? null : await upstoxMargin(t, ltp)
  if (m && m.required > m.available)
    throw new Error('Not enough margin: needs ' + m.required + ', available ' + m.available)
  await sendUpstox(t, ltp)
}

async function sendUpstox(t: Ticket, ltp: number): Promise<void> {
  const key = upstoxKey(t.sym)
  if (!key) throw new Error('Open an Upstox stock, future or option to trade live')
  if (t.sl === undefined && t.tp === undefined) {
    await upstoxPlaceOrder({
      instrument_token: key,
      quantity: t.qty,
      transaction_type: t.side,
      product: t.product,
      order_type: t.type === 'STOP' ? 'SL-M' : t.type,
      price: t.type === 'LIMIT' ? t.price : 0,
      trigger_price: t.type === 'STOP' ? t.price : 0
    })
    return
  }
  const rules = [
    {
      strategy: 'ENTRY',
      trigger_type: t.type === 'STOP' ? (t.side === 'BUY' ? 'ABOVE' : 'BELOW') : 'IMMEDIATE',
      trigger_price: t.type === 'MARKET' ? ltp : (t.price ?? 0)
    },
    ...(t.tp !== undefined
      ? [{ strategy: 'TARGET', trigger_type: 'IMMEDIATE', trigger_price: t.tp }]
      : []),
    ...(t.sl !== undefined
      ? [{ strategy: 'STOPLOSS', trigger_type: 'IMMEDIATE', trigger_price: t.sl }]
      : [])
  ]
  await upstoxCall('placeGtt', {
    body: {
      type: 'MULTIPLE',
      quantity: t.qty,
      product: t.product,
      instrument_token: key,
      transaction_type: t.side,
      rules
    }
  })
}

interface LiveJson {
  data?: Array<{
    order_id?: string
    gtt_order_id?: string
    instrument_token: string
    trading_symbol?: string
    tradingsymbol?: string
    transaction_type?: string
    quantity: number
    price?: number
    trigger_price?: number
    average_price?: number
    pnl?: number
    status?: string
    rules?: Array<{ strategy: string; trigger_price: number; status?: string }>
  }>
}

const DONE = /complete|rejected|cancel/i

/** Open positions, working orders and live GTT orders of one instrument, or of the whole account without a key. */
export async function liveRows(key?: string): Promise<LiveRow[]> {
  const [pos, orders, gtt] = await Promise.all([
    upstoxCall<LiveJson>('positions'),
    upstoxCall<LiveJson>('orderBook'),
    upstoxCall<LiveJson>('gttOrders')
  ])
  const mine = (j: LiveJson) => (j.data ?? []).filter((x) => !key || x.instrument_token === key)
  const name = (x: NonNullable<LiveJson['data']>[number]) =>
    key ? '' : (x.trading_symbol ?? x.tradingsymbol ?? x.instrument_token) + ' · '
  return [
    ...mine(pos)
      .filter((p) => p.quantity !== 0)
      .map((p, i) => ({
        id: 'pos' + i,
        kind: 'position' as const,
        text: name(p) + 'Position ' + p.quantity + ' @ ' + p.average_price + ' · P&L ' + p.pnl
      })),
    ...mine(orders)
      .filter((o) => !DONE.test(o.status ?? ''))
      .map((o) => ({
        id: o.order_id ?? '',
        kind: 'order' as const,
        text:
          name(o) +
          o.transaction_type +
          ' ' +
          o.quantity +
          ' @ ' +
          (o.price || o.trigger_price || 'market') +
          ' · ' +
          o.status
      })),
    ...mine(gtt)
      .filter((g) =>
        g.rules?.some((r) => !/completed|cancelled|failed|expired/i.test(r.status ?? ''))
      )
      .map((g) => ({
        id: g.gtt_order_id ?? '',
        kind: 'gtt' as const,
        text:
          name(g) +
          'GTT ' +
          g.quantity +
          ' · ' +
          (g.rules ?? []).map((r) => r.strategy + ' ' + r.trigger_price).join(', ')
      }))
  ]
}

/** Moves a waiting Upstox order to a new price (limit price, or trigger price of a stop order). */
export async function modifyUpstox(
  id: string,
  type: string,
  validity: string | undefined,
  oldPrice: number | undefined,
  qty: number,
  v: number,
  newQty?: number
): Promise<void> {
  const t = type.toUpperCase()
  if (t !== 'LIMIT' && t !== 'SL' && t !== 'SL-M')
    throw new Error('This order has no price to change')
  await upstoxModifyOrder({
    order_id: id,
    order_type: t,
    validity: validity === 'IOC' ? 'IOC' : 'DAY',
    price: t === 'LIMIT' ? v : t === 'SL' ? oldPrice || v : 0,
    trigger_price: t === 'LIMIT' ? 0 : v,
    quantity: newQty ?? qty
  })
  ordersChanged()
}

export async function cancelLive(row: LiveRow): Promise<void> {
  if (row.kind === 'order') await upstoxCall('cancelOrder', { query: { order_id: row.id } })
  if (row.kind === 'gtt') await upstoxCall('cancelGtt', { body: { gtt_order_id: row.id } })
  ordersChanged()
}
