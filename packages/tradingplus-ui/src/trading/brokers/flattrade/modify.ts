import { flattradeModifyOrder } from '@tradingplus/data-adapters'
import { ordersChanged } from '../../shared'

type Change = Parameters<typeof flattradeModifyOrder>[1]

/** Moves a waiting Flattrade order (an OrderBook row) to a new price: the limit price, or the trigger of a stop order. */
export async function modifyFlattrade(
  row: Record<string, string>,
  v: number,
  qty?: number
): Promise<void> {
  const type = row.prctyp
  if (type !== 'LMT' && type !== 'SL-LMT' && type !== 'SL-MKT')
    throw new Error('This order has no price to change')
  await flattradeModifyOrder(row.norenordno, {
    exch: row.exch,
    tsym: row.tsym,
    qty: qty ?? Number(row.qty),
    trantype: row.trantype === 'S' ? 'S' : 'B',
    prd: row.prd,
    prctyp: type as Change['prctyp'],
    prc: type === 'LMT' ? v : type === 'SL-LMT' ? Number(row.prc) || v : 0,
    trgprc: type === 'LMT' ? undefined : v
  })
  ordersChanged()
}
