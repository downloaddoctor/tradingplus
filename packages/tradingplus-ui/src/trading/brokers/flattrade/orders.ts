import { flattradePlaceOrder } from '@tradingplus/data-adapters'
import type { Ticket } from '../../trading'

/** Contract of a 'flattrade:<exch>:<tsym>:<token>' chart symbol; indices cannot be traded. */
export function flattradeTarget(sym: string): { exch: string; tsym: string } | null {
  const m = /^flattrade:([A-Z]+):([^:]+):\d+$/.exec(sym)
  return m && !/^(nifty( .*)?|banknifty|finnifty|midcpnifty|sensex|bankex|india vix)$/i.test(m[2])
    ? { exch: m[1], tsym: m[2] }
    : null
}

export async function placeFlattrade(t: Ticket): Promise<void> {
  const c = flattradeTarget(t.sym)
  if (!c) throw new Error('Open a Flattrade stock, future or option to trade live')
  if (t.sl !== undefined || t.tp !== undefined)
    throw new Error('Flattrade orders here have no stop loss or target: send a plain order')
  const cash = c.exch === 'NSE' || c.exch === 'BSE'
  await flattradePlaceOrder({
    ...c,
    qty: t.qty,
    trantype: t.side === 'BUY' ? 'B' : 'S',
    prd: t.product === 'I' ? 'I' : cash ? 'C' : 'M',
    prctyp: t.type === 'MARKET' ? 'MKT' : t.type === 'LIMIT' ? 'LMT' : 'SL-MKT',
    prc: t.type === 'LIMIT' ? t.price : 0,
    trgprc: t.type === 'STOP' ? t.price : undefined
  })
}
