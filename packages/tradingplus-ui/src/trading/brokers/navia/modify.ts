import { naviaAccount, naviaModifyOrder } from '@tradingplus/data-adapters'
import { ordersChanged } from '../../shared'

interface Row {
  exch?: string
  tsym?: string
  qty?: number
  trantype?: string
  prd?: string
  prctyp?: string
  prc?: number
  ordno?: string
  cl_ord_id?: string
  remarks?: string
}

/** Moves a waiting Navia order to a new price (limit price, or trigger of a stop order). The client order id changes; the order book is reloaded. */
export async function modifyNavia(
  row: Row,
  v: number,
  newQty?: number,
  want?: 'LIMIT' | 'STOP'
): Promise<void> {
  const a = naviaAccount()
  if (!a) throw new Error('Navia not logged in')
  const type = (row.prctyp ?? '').toUpperCase()
  const limit = want ? want === 'LIMIT' : type === 'LIMIT' || type === 'LMT'
  if (!want && !limit && !type.startsWith('SL'))
    throw new Error('This order has no price to change')
  if (!row.ordno || !row.exch || !row.tsym || !row.prd)
    throw new Error('Navia did not report everything needed to modify this order')
  const r = await naviaModifyOrder({
    ...a,
    exch: row.exch,
    tsym: row.tsym,
    qty: newQty ?? row.qty ?? 0,
    trantype: row.trantype?.toUpperCase() === 'SELL' ? 'Sell' : 'Buy',
    prc: limit ? String(v) : want ? '0' : String(row.prc ?? 0),
    trgprc: limit ? '0' : String(v),
    prd: row.prd,
    prctyp: want ? (limit ? 'LIMIT' : 'SL_M') : (row.prctyp as string),
    segment: 'EQ',
    remarks: row.remarks ?? '',
    ordno: row.ordno,
    cl_ord_id: row.cl_ord_id ?? ''
  })
  ordersChanged()
  if (r.Status && r.Status.toUpperCase() !== 'OK') throw new Error(r.Message ?? 'Modify failed')
}
