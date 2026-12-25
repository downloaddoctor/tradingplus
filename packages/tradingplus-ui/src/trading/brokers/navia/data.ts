import { liveBalance, rowsOf, useBrokerSource } from '../../brokerLayer'
import type { BrokerSource } from '../../brokerLayer'
import {
  naviaAccount,
  naviaCall,
  naviaCancelOrder,
  naviaFunds,
  naviaPositions,
  onNaviaOrder
} from '@tradingplus/data-adapters'
import type { NaviaAccount, NaviaPosition } from '@tradingplus/data-adapters'
import { useQuotes } from '../../accountTypes'
import { placeLive } from '../../trading'
import { rejectToast } from '../../../alerts/toastBuilders'
import { nameOf } from '../../format'
import { ORDER_TZ } from '../../orders'
import type { Order } from '../../orders'
import { openLotsOf, tradesOf } from '../../positions'
import { ordersChanged, shared } from '../../shared'
import { modifyNavia } from './modify'
import type { AccountData, OpenItem, OrderEvent, OrdersView, PendingItem } from '../../accountTypes'

// what each tab needs from the API
const NEED: Record<OrdersView, string[]> = {
  open: ['positions'],
  pending: ['status', 'orders'],
  closed: ['trades', 'orders']
}

// Navia live account (data-adapters brokers/navia). Row fields come from the PositionBook, ActivityOrderBook and
// TradeBook replies of the web client HAR. A row opens the chart of the same stock from the Navia provider
// ('navia:RVNL-EQ', BSE 'navia:BSE:<tsym>:<token>'); rows without an id are not listed.

// the Open tab also asks for 'trades' once a position card was opened (its execution rows): see loadTrades below

interface RawOrder {
  exch?: string
  tsym?: string
  trantype?: string
  qty?: number
  prc?: number
  prctyp?: string
  exchsts?: string
  ordno?: string
  cl_ord_id?: string
  // running number of the activity row
  OrderId?: number
  prd?: string
  trgprc?: number
  blprc?: number
  bpprc?: number
  remarks?: string
  rejreason?: string | null
  fillshares?: number
  avgprc?: number
  ordenttm?: string
  // GetLastOrderStatus code (HAR): '1111' working at the exchange, '1115' cancelled
  status?: string
}

interface RawTrade {
  ExchangeSegment?: string
  BuySell?: string
  Symbol?: string
  TradedQty?: number
  Price?: number
  TradePrice?: number
  AveragePrice?: number
  TradeDate?: string
  TradeId?: string
  OrderNo?: string
}

interface Reply<K extends string, V> {
  Status?: string
  StatusCode?: number
  Message?: string
  ResponceDataObject?: { [P in K]?: V } | null
}

// GetLastOrderStatus codes of an order that waits at the exchange: '1111' pending, '1113' modified (an order moved once is still waiting)
const isWorking = (status: string | undefined): boolean => status === '1111' || status === '1113'

// ActivityOrderBook is an activity log: one row per event ('Order Received', 'ORDER PENDING', 'ORDER MODIFIED',
// 'ORDER TRADED' ...), so one order has several rows. An order is still working only when none of its rows is final;
// the newest working row carries the current cl_ord_id (it changes on modify) and price.
interface Working {
  o: RawOrder
  log: OrderEvent[]
}

// values of an order that can change, with the name shown for each; blprc / bpprc = stop loss / target of a bracket order
const FIELDS = [
  ['qty', 'qty'],
  ['prc', 'price'],
  ['trgprc', 'trigger'],
  ['blprc', 'SL'],
  ['bpprc', 'TP']
] as const

// one activity row in plain words, against the row before it of the same order; null = nothing changed
function event(r: RawOrder, old: RawOrder | undefined): { title: string; detail: string } | null {
  const state = r.exchsts ?? ''
  const side = r.trantype?.toUpperCase() === 'SELL' ? 'Sell' : 'Buy'
  if (/traded/i.test(state))
    return {
      title: side === 'Buy' ? 'Bought' : 'Sold',
      detail:
        (r.fillshares || r.qty) +
        (r.avgprc ? ' @ ' + r.avgprc : r.prctyp === 'MKT' && r.prc ? ' @ ' + r.prc : '')
    }
  if (/reject/i.test(state)) return { title: side + ' rejected', detail: r.rejreason ?? '' }
  if (/cancel|expired/i.test(state))
    return { title: side + (/expired/i.test(state) ? ' expired' : ' cancelled'), detail: '' }
  if (old) {
    const changed: string[] = FIELDS.filter(([k]) => (old[k] || 0) !== (r[k] || 0)).map(
      ([k, label]) => label + ' ' + (old[k] || '-') + ' → ' + (r[k] || '-')
    )
    if (old.prctyp !== r.prctyp) changed.push('type ' + old.prctyp + ' → ' + r.prctyp)
    return changed.length ? { title: 'Modified', detail: changed.join(' · ') } : null
  }
  const levels = FIELDS.slice(2)
    .filter(([k]) => r[k])
    .map(([k, label]) => label + ' ' + r[k])
  return {
    title:
      side + (r.prctyp === 'LIMIT' ? ' limit' : r.prctyp === 'MKT' ? ' market' : '') + ' order',
    detail: [r.qty + (r.prc ? ' @ ' + r.prc : ''), ...levels].join(' · ')
  }
}

// What happened to one or more orders, oldest first. TradeBook's OrderNo is the client order id (cl_ord_id), not the
// exchange ordno; a modify changes it, so it is first resolved to the ordno and every row of that order is taken.
function timeline(rows: RawOrder[], orderNos: (string | undefined)[]): OrderEvent[] {
  const nos = new Set(orderNos.filter(Boolean))
  const ordnos = new Set(
    rows.filter((r) => r.ordno && (nos.has(r.cl_ord_id) || nos.has(r.ordno))).map((r) => r.ordno)
  )
  const all = rows
    .filter((r) => ordnos.has(r.ordno))
    .sort(
      (a, b) =>
        (a.ordenttm ?? '').localeCompare(b.ordenttm ?? '') || (a.OrderId ?? 0) - (b.OrderId ?? 0)
    )
  // 'received' rows only acknowledge a request and already carry its new values: the confirmation row shows them
  const done = all.filter((r) => !/received/i.test(r.exchsts ?? ''))
  const prev = new Map<string, RawOrder>()
  const out: OrderEvent[] = []
  for (const r of done.length ? done : all) {
    const e = event(r, prev.get(r.ordno ?? ''))
    prev.set(r.ordno ?? '', r)
    if (e) out.push({ time: (r.ordenttm ?? '').slice(11, 19), ...e })
  }
  return out
}

// orders that ended with no fill at all: they have no trade, so no other tab lists them
function droppedOrders(rows: RawOrder[]): Working[] {
  const by = new Map<string, RawOrder[]>()
  for (const o of rows) {
    if (!o.ordno) continue
    const a = by.get(o.ordno)
    if (a) a.push(o)
    else by.set(o.ordno, [o])
  }
  const out: Working[] = []
  for (const list of by.values()) {
    if (list.some((o) => /traded/i.test(o.exchsts ?? '') || (o.fillshares ?? 0) > 0)) continue
    const end = list.find((o) => /reject|cancel|expired/i.test(o.exchsts ?? ''))
    if (!end) continue
    // the cancel / reject row may carry no time: take it from another row of the same order
    const ordenttm = [end, ...list].find((o) => tradeTime(o.ordenttm) > 0)?.ordenttm
    out.push({ o: { ...end, ordenttm }, log: timeline(rows, [end.ordno]) })
  }
  return out
}
const EPS = 1e-6

/** Chart symbol of a Navia instrument: NSE 'RVNL-EQ' = 'navia:RVNL-EQ' (the Navia provider); BSE needs the row token ('navia:BSE:<tsym>:<token>'), else null (row not listed). */
function naviaChartSym(exch: string | undefined, tsym: string, token?: number): string | null {
  if (exch === 'BSE' && token && token > 0) return 'navia:BSE:' + tsym + ':' + token
  if (exch !== 'BSE') return 'navia:' + tsym
  // a BSE row without a token has no Navia id: it is not listed (no other provider's data is shown for a broker account)
  return null
}

// IST date and time ('DD-MM-YYYY HH:MM:SS', 'YYYY-MM-DD HH:MM:SS' or 'HH:MM:SS DD-MM-YYYY', '-' or '/') -> epoch seconds.
// 0 = unknown: never the current time, which would move an old order to today
function tradeTime(s: string | undefined): number {
  const text = s ?? ''
  const t = /(\d\d):(\d\d):(\d\d)/.exec(text)
  const dmy = /(\d\d)[-/](\d\d)[-/](\d{4})/.exec(text)
  const ymd = /(\d{4})[-/](\d\d)[-/](\d\d)/.exec(text)
  const day = ymd ? [ymd[1], ymd[2], ymd[3]] : dmy ? [dmy[3], dmy[2], dmy[1]] : null
  if (!day || !t) return 0
  return Date.UTC(+day[0], +day[1] - 1, +day[2], +t[1], +t[2], +t[3]) / 1000 - ORDER_TZ
}

async function pull<K extends string, V>(
  a: NaviaAccount,
  activity: string,
  key: K,
  extra: Record<string, unknown>
): Promise<V[]> {
  const r = await shared('navia:' + activity, 30000, async () => {
    const ask = () => naviaCall<Reply<K, V[]>>(activity, { ...a, prd: '', ...extra })
    let res = await ask()
    // right after an order the web client's parallel reads draw StatusCode 8 'Too many requests' on one of them (HAR: TradeBook), so wait and ask again
    for (
      let i = 0;
      i < 2 && (res.StatusCode === 8 || /too many requests/i.test(res.Message ?? ''));
      i++
    ) {
      await new Promise((ok) => setTimeout(ok, 1500))
      res = await ask()
    }
    return res
  })
  if (r.Status && r.Status.toUpperCase() !== 'OK')
    throw new Error(r.Message ?? activity + ' failed')
  return r.ResponceDataObject?.[key] ?? []
}

function toOrders(trades: RawTrade[]): Order[] {
  return trades
    .filter((x) => naviaChartSym(x.ExchangeSegment, x.Symbol ?? ''))
    .map((x) => ({
      id: 'navia|' + (x.TradeId ?? x.OrderNo),
      sym: naviaChartSym(x.ExchangeSegment, x.Symbol ?? '') ?? '',
      side: x.BuySell?.toUpperCase() === 'SELL' ? 'SELL' : 'BUY',
      qty: x.TradedQty ?? 0,
      price: x.TradePrice || x.AveragePrice || x.Price || 0,
      time: tradeTime(x.TradeDate),
      ordno: x.OrderNo
    }))
}

export async function naviaFills(): Promise<Order[]> {
  const a = naviaAccount()
  if (!a) return []
  return toOrders(await pull<'AllTrades', RawTrade>(a, 'TradeBook', 'AllTrades', {}))
}

// The Navia API behind the common broker layer (brokerLayer.ts): it decides when to ask, what to cache and when the cash is read again.
const withAccount = <T>(fn: (a: NaviaAccount) => Promise<T[]>): Promise<T[]> => {
  const a = naviaAccount()
  return a ? fn(a) : Promise.resolve([])
}

const SOURCE: BrokerSource = {
  id: 'navia',
  label: 'Navia',
  need: NEED,
  sets: {
    positions: () => shared('navia:PositionBook', 30000, naviaPositions),
    orders: () =>
      withAccount((a) =>
        pull<'AllOrders', RawOrder>(a, 'ActivityOrderBook', 'AllOrders', { status: 'ALL' })
      ),
    // one row per order with its current status: what the web client polls after PlaceOrder
    status: () =>
      withAccount((a) =>
        pull<'AllOrders', RawOrder>(a, 'GetLastOrderStatus', 'AllOrders', { status: 'ORDER' })
      ),
    trades: () => withAccount((a) => pull<'AllTrades', RawTrade>(a, 'TradeBook', 'AllTrades', {}))
  },
  // while an order waits only the one-row-per-order status is polled
  watchKey: 'navia:GetLastOrderStatus',
  pushed: onNaviaOrder,
  watch: (d) => {
    if (rowsOf<RawOrder>(d, 'status').some((o) => isWorking(o.status))) return true
    const rows = rowsOf<RawOrder>(d, 'orders')
    // just sent: the order book has only the 'received' row (no exchange number yet), for a short while
    const now = Date.now() / 1000
    return rows.some(
      (r) =>
        !r.ordno &&
        /received/i.test(r.exchsts ?? '') &&
        now - tradeTime(r.ordenttm) < 120 &&
        !rows.some((x) => x.ordno && x.cl_ord_id === r.cl_ord_id)
    )
  },
  funds: async () => (await naviaFunds()).available,
  closedCount: (d) => ({
    ...(d.positions
      ? { positions: (d.positions as NaviaPosition[]).filter((p) => !p.netqty).length }
      : {}),
    ...(d.trades ? { trades: tradesOf(toOrders(d.trades as RawTrade[])).length } : {})
  })
}

export function useNaviaData(): AccountData {
  const b = useBrokerSource(SOURCE, naviaAccount()?.uid ?? null)
  const positions = rowsOf<NaviaPosition>(b.data, 'positions')
  const rawOrders = rowsOf<RawOrder>(b.data, 'orders')
  const orders = toOrders(rowsOf<RawTrade>(b.data, 'trades'))
  const lots = openLotsOf(orders)
  const closed = tradesOf(orders).map((t) => ({
    ...t,
    name: nameOf(t.sym),
    log: timeline(rawOrders, [t.entryOrder.ordno, t.exitOrder.ordno])
  }))
  const held = positions.filter(
    (p) => Math.abs(p.netqty) > EPS && naviaChartSym(p.exch, p.tsym, p.token)
  )
  const ltp = useQuotes(held.map((p) => naviaChartSym(p.exch, p.tsym, p.token) ?? ''))
  const open: OpenItem[] = held.map((p) => {
    const sym = naviaChartSym(p.exch, p.tsym, p.token) ?? ''
    const list = lots.get(sym) ?? []
    return {
      sym,
      name: nameOf(sym),
      net: p.netqty,
      avg: p.netavgprc,
      ltp: ltp[sym] ?? (p.lp || null),
      mult: 1,
      product: p.prd === 'MIS' ? ('I' as const) : ('D' as const),
      time: list[0]?.time ?? 0,
      list,
      note: p.prd
    }
  })

  const pending: PendingItem[] = rowsOf<RawOrder>(b.data, 'status')
    .filter((o) => isWorking(o.status) && o.ordno && naviaChartSym(o.exch, o.tsym ?? ''))
    .map((o) => ({
      log: timeline(rawOrders, [o.ordno]),
      id: o.ordno ?? '',
      sym: naviaChartSym(o.exch, o.tsym ?? '') ?? '',
      name: nameOf(naviaChartSym(o.exch, o.tsym ?? '') ?? ''),
      side: o.trantype?.toUpperCase() === 'SELL' ? ('SELL' as const) : ('BUY' as const),
      text: String(o.qty ?? ''),
      price: o.prc || o.trgprc || null,
      ltp: null,
      detail: [o.prctyp, 'Pending'].filter(Boolean).join(' · '),
      product: o.prd === 'MIS' || o.prd === 'I' ? ('I' as const) : ('D' as const),
      modify: (c) => modifyNavia(o, c.price, c.qty),
      cancel: async () => {
        const a = naviaAccount()
        if (!a) throw new Error('Navia not logged in')
        const r = await naviaCancelOrder({
          ...a,
          ordno: o.ordno ?? '',
          cl_ord_id: o.cl_ord_id ?? ''
        })
        if (r.Status && r.Status.toUpperCase() !== 'OK')
          throw new Error(r.Message ?? 'Cancel failed')
        // NaviaReply has no StatusCode: the order may not exist any more, so reload either way
        ordersChanged()
      }
    }))

  const dropped = droppedOrders(rawOrders)
    .filter(({ o }) => naviaChartSym(o.exch, o.tsym ?? ''))
    .map(({ o, log }) => ({
      log,
      id: o.ordno ?? '',
      sym: naviaChartSym(o.exch, o.tsym ?? '') ?? '',
      name: nameOf(naviaChartSym(o.exch, o.tsym ?? '') ?? ''),
      side: o.trantype?.toUpperCase() === 'SELL' ? ('SELL' as const) : ('BUY' as const),
      text: String(o.qty ?? ''),
      price: o.prc || o.trgprc || null,
      time: tradeTime(o.ordenttm),
      status: /reject/i.test(o.exchsts ?? '')
        ? 'Rejected'
        : /expired/i.test(o.exchsts ?? '')
          ? 'Expired'
          : 'Cancelled'
    }))

  // realized P&L of today comes from the position rows (closed ones keep their rpnl)
  const realized = positions.reduce((s, p) => s + (p.rpnl || 0), 0)

  return {
    open,
    pending,
    closed,
    dropped,
    orders,
    realized,
    balance: liveBalance(b.balance, open),
    loading: b.loading,
    setView: b.setView,
    loadTrades: () => b.addNeed('trades'),
    loadPending: () => {
      b.addNeed('status')
      b.addNeed('orders')
    },
    closeNow: (item) => {
      if (item.ltp === null || !item.product) return
      void placeLive(
        {
          sym: item.sym,
          side: item.net > 0 ? 'SELL' : 'BUY',
          type: 'MARKET',
          qty: Math.abs(item.net),
          product: item.product
        },
        item.ltp
      ).catch((e: unknown) =>
        rejectToast(item.sym, e, item.net > 0 ? 'SELL' : 'BUY', 'close ' + Math.abs(item.net))
      )
    },
    // only the amount on the card: one Limits request, nothing else is reloaded
    refresh: b.refreshBalance,
    error: b.error,
    empty: 'No positions, orders or trades.',
    confirmCancel: true,
    noStops: true
  }
}
