import {
  flattradeCall,
  flattradeCancelOrder,
  flattradePlaceOrder
} from '@tradingplus/data-adapters'
import type { Ticket } from '../../trading'
import type { EmulatedExits } from '../registry'

/** Contract of a 'flattrade:<exch>:<tsym>:<token>' chart symbol; indices cannot be traded. */
export function flattradeTarget(sym: string): { exch: string; tsym: string } | null {
  const m = /^flattrade:([A-Z]+):([^:]+):\d+$/.exec(sym)
  return m && !/^(nifty( .*)?|banknifty|finnifty|midcpnifty|sensex|bankex|india vix)$/i.test(m[2])
    ? { exch: m[1], tsym: m[2] }
    : null
}

const productOf = (t: Ticket, exch: string): string =>
  t.product === 'I' ? 'I' : exch === 'NSE' || exch === 'BSE' ? 'C' : 'M'

/** Sends one plain order (no stop loss or target) and returns its order number. */
async function sendFlattrade(t: Ticket): Promise<string> {
  const c = flattradeTarget(t.sym)
  if (!c) throw new Error('Open a Flattrade stock, future or option to trade live')
  if (t.sl !== undefined || t.tp !== undefined)
    throw new Error('Flattrade orders here have no stop loss or target: send a plain order')
  const r = await flattradePlaceOrder({
    ...c,
    qty: t.qty,
    trantype: t.side === 'BUY' ? 'B' : 'S',
    prd: productOf(t, c.exch),
    prctyp: t.type === 'MARKET' ? 'MKT' : t.type === 'LIMIT' ? 'LMT' : 'SL-MKT',
    prc: t.type === 'LIMIT' ? t.price : 0,
    trgprc: t.type === 'STOP' ? t.price : undefined
  })
  return typeof r.norenordno === 'string' ? r.norenordno : ''
}

export async function placeFlattrade(t: Ticket): Promise<void> {
  await sendFlattrade(t)
}

/** Stop loss and target held by the app: the position book tells when the entry filled and when the position is flat. */
export const flattradeEmulated: EmulatedExits = {
  netQty: async (t) => {
    const c = flattradeTarget(t.sym)
    if (!c) return null
    try {
      const rows = await flattradeCall<Array<Record<string, string>>>('PositionBook')
      if (!Array.isArray(rows)) return null
      const prd = productOf(t, c.exch)
      return rows
        .filter((x) => x.exch === c.exch && x.tsym === c.tsym && x.prd === prd)
        .reduce((s, x) => s + (Number(x.netqty) || 0), 0)
    } catch {
      return null
    }
  },
  send: (t) => sendFlattrade(t),
  cancel: async (id) => {
    await flattradeCancelOrder(id)
  }
}
