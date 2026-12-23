// THE order rules of a live or demo order, pure: quantity and price limits, and the estimated charges.

export type Segment = 'delivery' | 'intraday' | 'future' | 'option'

export interface OrderRules {
  tick: number
  // quantity goes in multiples of the lot, the lot is also the minimum
  lot: number
  // real size of one counted unit (0.01 for crypto, else 1): real size = units x unit
  unit?: number
  maxQty?: number
  minPrice?: number
  maxPrice?: number
}

/** The first rule this order breaks, in words, or null. A market order has no price to check. */
export function ruleError(r: OrderRules, qty: number, price?: number): string | null {
  if (qty < r.lot) return 'Minimum quantity is ' + r.lot
  if (Math.abs(qty / r.lot - Math.round(qty / r.lot)) > 1e-9)
    return 'Quantity must be a multiple of ' + r.lot
  if (r.maxQty !== undefined && qty > r.maxQty) return 'Maximum quantity is ' + r.maxQty
  if (price === undefined) return null
  if (r.minPrice !== undefined && price < r.minPrice) return 'Minimum price is ' + r.minPrice
  if (r.maxPrice !== undefined && price > r.maxPrice) return 'Maximum price is ' + r.maxPrice
  return null
}

// NSE rates as published on upstox.com/brokerage-charges (Dec 2026), as fractions of the traded value
const RATES: Record<
  Segment,
  { percent?: number; sttBuy: number; sttSell: number; exchange: number; stamp: number; dp: number }
> = {
  delivery: { sttBuy: 0.001, sttSell: 0.001, exchange: 0.0000307, stamp: 0.00015, dp: 20 },
  intraday: {
    percent: 0.001,
    sttBuy: 0,
    sttSell: 0.00025,
    exchange: 0.0000307,
    stamp: 0.00003,
    dp: 0
  },
  future: {
    percent: 0.0005,
    sttBuy: 0,
    sttSell: 0.0005,
    exchange: 0.0000183,
    stamp: 0.00002,
    dp: 0
  },
  option: { sttBuy: 0, sttSell: 0.0015, exchange: 0.0003553, stamp: 0.00003, dp: 0 }
}
const SEBI = 0.000001
const GST = 0.18

/** Estimated charges of one executed order. brokerage = the flat fee per order (intraday and futures pay the lower of it and their percentage). */
export function estimateCharges(
  segment: Segment,
  side: 'BUY' | 'SELL',
  value: number,
  brokerage: number
): number {
  if (!(value > 0)) return 0
  const r = RATES[segment]
  const fee = r.percent === undefined ? brokerage : Math.min(brokerage, value * r.percent)
  const exchange = value * r.exchange
  const dp = side === 'SELL' ? r.dp : 0
  const stt = value * (side === 'BUY' ? r.sttBuy : r.sttSell)
  const stamp = side === 'BUY' ? value * r.stamp : 0
  const total = fee + exchange + dp + stt + stamp + value * SEBI + GST * (fee + exchange + dp)
  return Math.round(total * 100) / 100
}
