import { useEffect, useState } from 'react'
import { visibleInterval } from '../data'
import { market } from '@tradingplus/data-adapters'
import type { Order } from './orders'

// one shape for every account (imported report, paper, live broker), so they all render the same

export interface OpenItem {
  sym: string
  name: string
  // signed: negative = short
  net: number
  avg: number
  ltp: number | null
  // contract multiplier for P&L
  mult: number
  // order product of a live broker position (I = intraday, D = delivery); absent = unknown, so no close button
  product?: 'I' | 'D'
  // latest execution (seconds), 0 = unknown
  time: number
  // executions of this symbol, newest first
  list: Order[]
  note?: string
  // stop loss and target held for this position, when the account knows them
  sl?: number
  tp?: number
  // sets or removes the exits of the position (undefined = none); absent when the account cannot
  setExits?: (c: { sl?: number; tp?: number }) => Promise<void>
  // ids of the waiting orders that act as this position's stop loss / target (drawn as its levels, not as lines)
  exitIds?: string[]
}

// one entry of an order's activity history, as the broker reported it
export interface OrderEvent {
  time: string
  title: string
  detail: string
}

export interface PendingItem {
  id: string
  sym: string
  name: string
  side: 'BUY' | 'SELL' | null
  text: string
  price: number | null
  ltp: number | null
  detail: string
  // order product (I = intraday, D = delivery), when the source knows it
  product?: 'I' | 'D'
  // quantity as a number, when the source knows it (else text carries it)
  qty?: number
  // activity history of the order, oldest first
  log?: OrderEvent[]
  cancel: () => Promise<void> | void
  // moves the waiting order to this price; only for brokers that can modify (the chart drag uses it)
  // sl / tp: a key that is present sets (or, when undefined, removes) the exit; an absent key keeps it
  modify?: (c: {
    price: number
    qty: number
    type?: 'LIMIT' | 'STOP'
    sl?: number
    tp?: number
  }) => Promise<void>
  // exits that follow the order once it fills
  sl?: number
  tp?: number
}

export interface ClosedItem {
  id: string
  sym: string
  name: string
  side: 'BUY' | 'SELL'
  qty: number
  entry: number
  exit: number
  pnl: number
  entryTime: number | null
  time: number
  // activity history of the entry and exit orders, oldest first
  log?: OrderEvent[]
}

// an order that ended without any trade (cancelled, rejected, expired)
export interface DroppedItem {
  id: string
  sym: string
  name: string
  side: 'BUY' | 'SELL'
  text: string
  price: number | null
  status: string
  time: number
  log?: OrderEvent[]
}

export type OrdersView = 'open' | 'pending' | 'closed'

export interface AccountData {
  // the orders tab being shown; sources that load per view (Navia) fetch only what it needs
  setView?: (view: OrdersView) => void
  // a position card was opened: load the executions listed inside it
  loadTrades?: () => void
  // the chart needs the waiting orders too, whatever tab is shown
  loadPending?: () => void
  // asks the broker again for what the card shows (balance, positions)
  refresh?: () => Promise<void> | void
  open: OpenItem[]
  pending: PendingItem[]
  closed: ClosedItem[]
  // listed under the Closed tab; never counted in performance
  dropped?: DroppedItem[]
  orders: Order[]
  realized: number
  // cash available in the live broker account; undefined when the source has no balance
  balance?: number
  loading: boolean
  error: string
  empty: string
  // records a closing order at a price the user types (imported reports)
  closeAt?: (item: OpenItem, price: number) => void
  // closes at the market price (paper)
  closeNow?: (item: OpenItem) => void
  removeOrder?: (id: string) => void
  // cancelling sends a real request: ask first
  confirmCancel?: boolean
  noStops?: boolean
}

export const EPS = 1e-6

export function bySym(orders: Order[]): Map<string, Order[]> {
  const by = new Map<string, Order[]>()
  for (const o of [...orders].sort((a, b) => b.time - a.time)) {
    const a = by.get(o.sym)
    if (a) a.push(o)
    else by.set(o.sym, [o])
  }
  return by
}

export function useQuotes(ids: string[]): Record<string, number> {
  const key = [...new Set(ids)].sort().join(',')
  const [q, setQ] = useState<Record<string, number>>({})
  useEffect(() => {
    if (!key) return
    const list = key.split(',')
    const ctl = new AbortController()
    const load = async () => {
      try {
        const r = await market.quotes(list, ctl.signal)
        if (ctl.signal.aborted) return
        const next: Record<string, number> = {}
        for (const id of list) if (r[id]) next[id] = r[id].price
        setQ(next)
      } catch {
        // retried on the next poll
      }
    }
    void load()
    const stop = visibleInterval(() => void load(), 3000)
    return () => {
      ctl.abort()
      stop()
    }
  }, [key])
  return q
}
