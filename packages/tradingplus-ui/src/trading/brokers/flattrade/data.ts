import { useEffect } from 'react'
import {
  flattradeAccount,
  flattradeCall,
  flattradeCancelOrder,
  flattradeFunds,
  onFlattradeOrder
} from '@tradingplus/data-adapters'
import { liveBalance, rowsOf, useBrokerSource } from '../../brokerLayer'
import type { BrokerSource } from '../../brokerLayer'
import { useQuotes } from '../../accountTypes'
import type { AccountData, OpenItem, OrdersView, PendingItem } from '../../accountTypes'
import { placeLive } from '../../trading'
import { firePriceToast } from '../../../alerts/toastEvents'
import { nameOf } from '../../format'
import { ORDER_TZ } from '../../orders'
import type { Order } from '../../orders'
import { openLotsOf, tradesOf } from '../../positions'
import { ordersChanged, shared } from '../../shared'
import { modifyFlattrade } from './modify'

// Flattrade live account (data-adapters brokers/flattrade). Every reply value is a string.
type Row = Record<string, string>

const NEED: Record<OrdersView, string[]> = {
  open: ['positions', 'holdings'],
  pending: ['orders'],
  closed: ['trades', 'orders']
}
const WORKING = /^(OPEN|PENDING|TRIGGER_PENDING)$/i
const EPS = 1e-6

const symOf = (r: Row): string => 'flattrade:' + r.exch + ':' + r.tsym + ':' + r.token

// 'DD-MM-YYYY HH:MM:SS' or 'HH:MM:SS DD-MM-YYYY' in IST -> epoch seconds, 0 = unknown
function timeOf(text = ''): number {
  const t = /(\d\d):(\d\d):(\d\d)/.exec(text)
  const d = /(\d\d)-(\d\d)-(\d{4})/.exec(text)
  if (!t || !d) return 0
  return Date.UTC(+d[3], +d[2] - 1, +d[1], +t[1], +t[2], +t[3]) / 1000 - ORDER_TZ
}

const list = (name: string, route: 'PositionBook' | 'OrderBook' | 'TradeBook' | 'Holdings') => () =>
  shared('flattrade:' + name, 30000, () =>
    flattradeCall<Row[]>(route, route === 'Holdings' ? { prd: 'C' } : {})
  )

const toOrders = (trades: Row[]): Order[] =>
  trades.map((x) => ({
    id: 'flattrade|' + x.norenordno + '|' + x.flid,
    sym: symOf(x),
    side: x.trantype === 'S' ? 'SELL' : 'BUY',
    qty: Number(x.flqty) || 0,
    price: Number(x.flprc) || 0,
    time: timeOf(x.fltm || x.norentm),
    ordno: x.norenordno
  }))

export async function flattradeFills(): Promise<Order[]> {
  return flattradeAccount() ? toOrders(await list('TradeBook', 'TradeBook')()) : []
}

const SOURCE: BrokerSource = {
  id: 'flattrade',
  label: 'Flattrade',
  need: NEED,
  sets: {
    positions: list('PositionBook', 'PositionBook'),
    holdings: list('Holdings', 'Holdings'),
    orders: list('OrderBook', 'OrderBook'),
    trades: list('TradeBook', 'TradeBook')
  },
  watchKey: 'flattrade:OrderBook',
  watch: (d) => rowsOf<Row>(d, 'orders').some((o) => WORKING.test(o.status ?? '')),
  funds: () => flattradeFunds(),
  closedCount: (d) => ({
    ...(d.trades ? { trades: tradesOf(toOrders(d.trades as Row[])).length } : {})
  })
}

export function useFlattradeData(): AccountData {
  const uid = flattradeAccount()?.uid ?? null
  const b = useBrokerSource(SOURCE, uid)
  // pushed order updates: the shown tab reloads at once
  useEffect(() => onFlattradeOrder(ordersChanged), [uid])
  const positions = rowsOf<Row>(b.data, 'positions')
  const orderRows = rowsOf<Row>(b.data, 'orders')
  const orders = toOrders(rowsOf<Row>(b.data, 'trades'))
  const lots = openLotsOf(orders)
  const closed = tradesOf(orders).map((t) => ({ ...t, name: nameOf(t.sym), log: [] }))

  // delivery holdings plus today's delivery trades of the same stock
  const held = new Map<string, { row: Row; net: number; avg: number }>()
  for (const h of rowsOf<Record<string, unknown>>(b.data, 'holdings')) {
    const list = h.exch_tsym as Row[] | undefined
    const row = list?.find((x) => x.exch === 'NSE') ?? list?.[0]
    if (!row) continue
    const n = (k: string) => Number(h[k]) || 0
    const net =
      n('btstqty') +
      n('holdqty') +
      n('unplgdqty') +
      n('benqty') +
      Math.max(n('npoadqty'), n('dpqty')) -
      n('usedqty')
    held.set(symOf(row), { row, net, avg: n('upldprc') })
  }
  const today: OpenItem[] = []
  const item = (row: Row, net: number, avg: number, product: 'I' | 'D', note: string): OpenItem => {
    const sym = symOf(row)
    const own = lots.get(sym) ?? []
    return {
      sym,
      name: nameOf(sym),
      net,
      avg,
      ltp: Number(row.lp) || null,
      mult: Number(row.prcftr) || 1,
      product,
      time: own[0]?.time ?? 0,
      list: own,
      note
    }
  }
  for (const p of positions) {
    const net = Number(p.netqty) || 0
    const have = p.prd === 'C' ? held.get(symOf(p)) : undefined
    if (have) {
      // a sale out of the holding is already taken off by usedqty: only today's buys are added
      if (net > 0) {
        have.avg = (have.avg * have.net + Number(p.netavgprc) * net) / (have.net + net)
        have.net += net
      }
    } else if (Math.abs(net) > EPS) {
      today.push(item(p, net, Number(p.netavgprc) || 0, p.prd === 'I' ? 'I' : 'D', p.prd))
    }
  }
  const delivery = [...held.values()]
    .filter((h) => h.net > EPS)
    .map((h) => item(h.row, h.net, h.avg, 'D', 'Holding'))
  const all = [...today, ...delivery]
  const ltp = useQuotes(all.map((p) => p.sym))
  const open = all.map((p) => ({ ...p, ltp: ltp[p.sym] ?? p.ltp }))

  const describe = (o: Row) => ({
    id: o.norenordno,
    sym: symOf(o),
    name: nameOf(symOf(o)),
    side: o.trantype === 'S' ? ('SELL' as const) : ('BUY' as const),
    text: o.qty ?? '',
    price: Number(o.prc) || Number(o.trgprc) || null,
    log: [
      {
        time: /\d\d:\d\d:\d\d/.exec(o.norentm ?? '')?.[0] ?? '',
        title: o.status ?? '',
        detail: o.rejreason ?? ''
      }
    ]
  })
  const pending: PendingItem[] = orderRows
    .filter((o) => WORKING.test(o.status ?? ''))
    .map((o) => ({
      ...describe(o),
      ltp: null,
      detail: [o.prctyp, 'Pending'].filter(Boolean).join(' · '),
      product: o.prd === 'I' ? ('I' as const) : ('D' as const),
      modify: (c) => modifyFlattrade(o, c.price, c.qty),
      cancel: async () => {
        try {
          await flattradeCancelOrder(o.norenordno)
        } finally {
          ordersChanged()
        }
      }
    }))
  const dropped = orderRows
    .filter((o) => /REJECT|CANCEL/i.test(o.status ?? '') && !(Number(o.fillshares) > 0))
    .map((o) => ({
      ...describe(o),
      time: timeOf(o.norentm),
      status: /REJECT/i.test(o.status) ? 'Rejected' : 'Cancelled'
    }))

  return {
    open,
    pending,
    closed,
    dropped,
    orders,
    realized: positions.reduce((s, p) => s + (Number(p.rpnl) || 0), 0),
    // holdings are not cash: only today's positions move the balance
    balance: liveBalance(b.balance, open.slice(0, today.length)),
    loading: b.loading,
    setView: b.setView,
    loadTrades: () => b.addNeed('trades'),
    loadPending: () => b.addNeed('orders'),
    closeNow: (p) => {
      if (p.ltp === null || !p.product) return
      void placeLive(
        {
          sym: p.sym,
          side: p.net > 0 ? 'SELL' : 'BUY',
          type: 'MARKET',
          qty: Math.abs(p.net),
          product: p.product
        },
        p.ltp
      ).catch((e: unknown) =>
        firePriceToast('Order rejected · ' + (e instanceof Error ? e.message : 'failed'), p.sym)
      )
    },
    refresh: b.refreshBalance,
    error: b.error,
    empty: 'No positions, holdings, orders or trades.',
    confirmCancel: true
  }
}
