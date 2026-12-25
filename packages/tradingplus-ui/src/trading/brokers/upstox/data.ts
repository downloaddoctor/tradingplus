import { useSyncExternalStore } from 'react'
import {
  getCredential,
  onCredentialChange,
  upstoxCall,
  upstoxFunds
} from '@tradingplus/data-adapters'
import { nameOf } from '../../format'
import { ORDER_TZ } from '../../orders'
import type { Order } from '../../orders'
import { tradesOf } from '../../positions'
import { liveBalance, rowsOf, useBrokerSource } from '../../brokerLayer'
import type { BrokerSource } from '../../brokerLayer'
import { shared } from '../../shared'
import { placeLive } from '../../trading'
import { cancelLive, modifyUpstox } from './orders'
import { rejectToast } from '../../../alerts/toastBuilders'
import type { LiveRow } from '../registry'
import { EPS, bySym } from '../../accountTypes'
import type { AccountData, OpenItem, PendingItem } from '../../accountTypes'

interface Raw {
  instrument_token?: string
  trading_symbol?: string
  tradingsymbol?: string
  symbol?: string
  scrip_name?: string
  strike_price?: string | number
  option_type?: string
  expiry?: string
  order_id?: string
  gtt_order_id?: string
  trade_id?: string
  trade_date?: string
  exchange_timestamp?: string
  order_timestamp?: string
  transaction_type?: 'BUY' | 'SELL'
  quantity: number
  t1_quantity?: number
  price?: number
  trigger_price?: number
  average_price?: number
  buy_price?: number
  sell_price?: number
  last_price?: number
  multiplier?: number
  product?: string
  status?: string
  rules?: Array<{ strategy: string; trigger_price: number; status?: string }>
  order_type?: string
  validity?: string
}

interface Reply {
  data?: Raw[]
  meta_data?: { page?: { total_pages?: number } }
}

const DONE = /complete|rejected|cancel/i
const RULE_DONE = /completed|cancelled|failed|expired/i
const MONTHS = 'janfebmaraprmayjunjulaugsepoctnovdec'

const liveSym = (x: Raw) =>
  x.instrument_token
    ? 'upstox:' + x.instrument_token
    : // no instrument key (old F&O trades): '#' marks a symbol that cannot be charted
      '#' + [x.symbol || x.scrip_name, x.expiry, x.strike_price, x.option_type].join(' ')
const liveName = (x: Raw) =>
  x.trading_symbol || x.tradingsymbol || x.symbol || x.scrip_name || x.instrument_token || '-'

// exchange time (IST), as '2023-10-19 09:23:23' or '03-Aug-2017 15:03:42'
function istSeconds(s: string): number {
  const iso = /^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d):(\d\d)/.exec(s)
  const dmy = /^(\d\d)-([A-Za-z]{3})-(\d{4}) (\d\d):(\d\d):(\d\d)/.exec(s)
  const p = iso
    ? [+iso[1], +iso[2] - 1, +iso[3], +iso[4], +iso[5], +iso[6]]
    : dmy
      ? [+dmy[3], MONTHS.indexOf(dmy[2].toLowerCase()) / 3, +dmy[1], +dmy[4], +dmy[5], +dmy[6]]
      : null
  if (!p) return Math.floor(Date.now() / 1000)
  return Date.UTC(p[0], p[1], p[2], p[3], p[4], p[5]) / 1000 - ORDER_TZ
}

/** Past trades of every segment, as far back as Upstox serves them (3 financial years). */
async function history(): Promise<Raw[]> {
  const now = new Date(Date.now() + ORDER_TZ * 1000)
  const fy = now.getUTCFullYear() - (now.getUTCMonth() < 3 ? 1 : 0)
  const out: Raw[] = []
  for (let page = 1; page <= 50; page++) {
    const r = await upstoxCall<Reply>('historicalTrades', {
      query: {
        start_date: fy - 2 + '-04-01',
        end_date: now.toISOString().slice(0, 10),
        page_number: page,
        page_size: 100
      }
    })
    out.push(...(r.data ?? []))
    if (page >= (r.meta_data?.page?.total_pages ?? 1)) break
  }
  return out
}

// every reader of the Upstox account goes through these, so one request serves them all
const read = async (name: Parameters<typeof upstoxCall>[0]): Promise<Raw[]> =>
  (await shared('upstox:' + name, 30000, () => upstoxCall<Reply>(name))).data ?? []
const pastTrades = (): Promise<Raw[]> => shared('upstox:history', 600000, history)

// executions from the past trades and today's trades
function upstoxOrders(past: Raw[], today: Raw[]) {
  const names = new Map<string, string>()
  const fills = new Map<string, Order>()
  const add = (x: Raw, price: number, time: number) => {
    const sym = liveSym(x)
    const side = x.transaction_type ?? 'BUY'
    const id = sym + '|' + side + '|' + x.trade_id
    names.set(sym, liveName(x))
    fills.set(id, { id, sym, side, qty: x.quantity, price, time })
  }
  // history has the date only: end of that day, so a daily chart lands on its candle
  for (const x of [...past].sort((a, b) => Number(a.trade_id) - Number(b.trade_id)))
    add(x, x.price ?? 0, istSeconds(x.trade_date + ' 23:59:59'))
  // today's trades carry the exact time and replace the history entry
  for (const x of today)
    add(x, x.average_price ?? 0, istSeconds(x.exchange_timestamp ?? x.order_timestamp ?? ''))
  return { orders: [...fills.values()], names }
}

export async function upstoxFills(): Promise<Order[]> {
  const [past, today] = await Promise.all([pastTrades(), read('trades')])
  return upstoxOrders(past, today).orders
}

// The Upstox API behind the common broker layer (brokerLayer.ts), like Navia: a tab asks only its own sets, once per
// visit; past trades are read once (10 min cache); an order placed or cancelled reloads the shown tab. No timer.
const UPSTOX: BrokerSource = {
  id: 'upstox',
  funds: () => upstoxFunds(),
  closedCount: (d): Record<string, number> =>
    d.past && d.today
      ? {
          trades: tradesOf(upstoxOrders(rowsOf<Raw>(d, 'past'), rowsOf<Raw>(d, 'today')).orders)
            .length
        }
      : {},
  label: 'Upstox',
  need: {
    open: ['positions', 'holdings', 'today', 'past'],
    pending: ['orders', 'gtt'],
    closed: ['today', 'past']
  },
  sets: {
    positions: () => read('positions'),
    holdings: () => read('holdings'),
    orders: () => read('orderBook'),
    gtt: () => read('gttOrders'),
    today: () => read('trades'),
    past: pastTrades
  }
}

export function useUpstoxData(): AccountData {
  // keyed by the login: another Upstox account must never show (or save) this one's cash
  const token = useSyncExternalStore(onCredentialChange, () => getCredential('upstox'))
  const b = useBrokerSource(UPSTOX, token || null)
  const past = rowsOf<Raw>(b.data, 'past')
  const snap = {
    positions: rowsOf<Raw>(b.data, 'positions'),
    holdings: rowsOf<Raw>(b.data, 'holdings'),
    orders: rowsOf<Raw>(b.data, 'orders'),
    gtt: rowsOf<Raw>(b.data, 'gtt'),
    today: rowsOf<Raw>(b.data, 'today')
  }

  const { orders, names } = upstoxOrders(past, snap.today)
  const lists = bySym(orders)

  const held = new Map<string, OpenItem>()
  for (const x of [...snap.holdings, ...snap.positions]) {
    const qty = x.quantity + (x.t1_quantity ?? 0)
    if (!qty) continue
    const sym = liveSym(x)
    const avg = x.average_price || (qty > 0 ? x.buy_price : x.sell_price) || 0
    const old = held.get(sym)
    const net = (old?.net ?? 0) + qty
    const list = lists.get(sym) ?? []
    held.set(sym, {
      sym,
      name: liveName(x),
      net,
      avg: old && net ? (old.avg * old.net + avg * qty) / net : avg,
      ltp: x.last_price ?? null,
      mult: x.multiplier ?? 1,
      product: x.product === 'I' ? 'I' : 'D',
      time: list[0]?.time ?? 0,
      list
    })
  }

  const cancel = async (row: LiveRow) => {
    // cancelLive drops the account data and the listeners above reload it
    await cancelLive(row)
  }
  const pending: PendingItem[] = [
    ...snap.orders
      .filter((o) => !DONE.test(o.status ?? ''))
      .map((o) => ({
        id: o.order_id ?? '',
        sym: liveSym(o),
        name: liveName(o),
        side: o.transaction_type ?? null,
        text: String(o.quantity),
        price: o.price || o.trigger_price || null,
        ltp: null,
        detail: o.status ?? '',
        product: o.product === 'I' ? ('I' as const) : ('D' as const),
        modify: /^(LIMIT|SL|SL-M)$/i.test(o.order_type ?? '')
          ? (c: { price: number; qty: number }) =>
              modifyUpstox(
                o.order_id ?? '',
                o.order_type ?? '',
                o.validity,
                o.price,
                o.quantity,
                c.price,
                c.qty
              )
          : undefined,
        cancel: () => cancel({ id: o.order_id ?? '', kind: 'order', text: liveName(o) })
      })),
    ...snap.gtt
      .filter((g) => g.rules?.some((r) => !RULE_DONE.test(r.status ?? '')))
      .map((g) => ({
        id: g.gtt_order_id ?? '',
        sym: liveSym(g),
        name: liveName(g),
        side: g.transaction_type ?? null,
        text: 'GTT ' + g.quantity,
        price: null,
        ltp: null,
        detail: (g.rules ?? []).map((r) => r.strategy + ' ' + r.trigger_price).join(', '),
        cancel: () => cancel({ id: g.gtt_order_id ?? '', kind: 'gtt', text: liveName(g) })
      }))
  ]
  const closed = tradesOf(orders).map((t) => ({ ...t, name: names.get(t.sym) ?? nameOf(t.sym) }))
  const open = [...held.values()].filter((p) => Math.abs(p.net) > EPS)

  return {
    open,
    pending,
    closed,
    orders,
    realized: closed.reduce((a, t) => a + t.pnl, 0),
    loading: b.loading,
    setView: b.setView,
    loadPending: () => {
      b.addNeed('orders')
      b.addNeed('gtt')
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
    balance: liveBalance(b.balance, open),
    refresh: b.refreshBalance,
    error: b.error,
    empty: 'No positions, orders or trades.',
    confirmCancel: true
  }
}
