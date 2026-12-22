import { useEffect } from 'react'
import { create } from 'zustand'
import { apiFetch } from '@tradingplus/data-adapters'
import { loadKv, saveKv } from '../data/storage'
import { ORDER_TZ } from './orders'
import type { Order } from './orders'
import { useOrders } from './ordersStore'

export interface Split {
  date: string
  ratio: number
}

const KEY = 'brokerSplits'
const CHECKED_KEY = 'brokerSplitsChecked'
// splits happen every few months to years: a symbol is checked again after this long, or when the rail button forces it
const RECHECK_MS = 90 * 24 * 3600 * 1000

interface SplitState {
  map: Record<string, Split[]>
  checked: Record<string, number>
  mark: (sym: string) => void
  set: (sym: string, list: Split[]) => void
}

export const useSplits = create<SplitState>((set, get) => ({
  map: {},
  checked: {},
  mark: (sym) => {
    const checked = { ...get().checked, [sym]: Date.now() }
    set({ checked })
    void saveKv(CHECKED_KEY, checked)
  },
  set: (sym, list) => {
    const map = { ...get().map, [sym]: list }
    set({ map })
    void saveKv(KEY, map)
  }
}))

let ready: Promise<void> | null = null
const loading = new Set<string>()

// Yahoo candles are split-adjusted, so orders must be adjusted the same way (events.splits of the chart call).
async function fetchSplits(sym: string): Promise<Split[] | null> {
  for (const suffix of /^\d+$/.test(sym) ? ['.BO'] : ['.NS', '.BO']) {
    try {
      const res = await apiFetch(
        'yahoo',
        '/v8/finance/chart/' +
          encodeURIComponent(sym + suffix) +
          '?interval=1d&range=max&events=split'
      )
      if (!res.ok) continue
      const json = (await res.json()) as {
        chart?: {
          result?: Array<{
            events?: {
              splits?: Record<string, { date: number; numerator: number; denominator: number }>
            }
          }> | null
        }
      }
      const r = json.chart?.result?.[0]
      if (!r) continue
      return Object.values(r.events?.splits ?? {})
        .map((s) => ({
          date: new Date(s.date * 1000).toISOString().slice(0, 10),
          ratio: s.numerator / s.denominator
        }))
        .filter((s) => s.ratio > 0 && Number.isFinite(s.ratio) && s.ratio !== 1)
        .sort((a, b) => a.date.localeCompare(b.date))
    } catch {
      return null
    }
  }
  return null
}

/** Fetches one symbol now and records the check, so a miss (no Yahoo listing) is not retried for a month. */
async function refreshSplits(sym: string): Promise<number | null> {
  if (loading.has(sym)) return null
  loading.add(sym)
  const old = useSplits.getState().map[sym] ?? []
  const list = await fetchSplits(sym)
  loading.delete(sym)
  if (list) useSplits.getState().set(sym, list)
  useSplits.getState().mark(sym)
  // number of split dates not stored before; null = the check failed or the symbol has no listing
  return list ? list.filter((s) => !old.some((o) => o.date === s.date)).length : null
}

/** Forces a split check of one symbol: the one on the chart (right rail button). Null when it has no imported order. */
export async function refreshSplitsNow(sym: string): Promise<number | null> {
  if (!useOrders.getState().orders.some((o) => o.sym === sym)) return null
  return refreshSplits(sym)
}

/** Loads (once, cached) the split history of each symbol and returns the map. */
export function useSplitsFor(syms: string[]): Record<string, Split[]> {
  const map = useSplits((s) => s.map)
  // only symbols that have an imported order need splits: an open chart (BTCUSDT → BTC) must not trigger BTC.NS / BTC.BO
  const held = useOrders((s) => s.orders)
  const have = new Set(held.map((o) => o.sym))
  const key = syms.filter((s) => have.has(s)).join(',')
  useEffect(() => {
    ready ??= Promise.all([
      loadKv<Record<string, Split[]>>(KEY, {}),
      loadKv<Record<string, number>>(CHECKED_KEY, {})
    ]).then(([saved, checked]) => {
      const st = useSplits.getState()
      useSplits.setState({ map: { ...saved, ...st.map }, checked: { ...checked, ...st.checked } })
    })
    void ready.then(async () => {
      for (const sym of key ? key.split(',') : []) {
        const at = useSplits.getState().checked[sym]
        if ((at && Date.now() - at < RECHECK_MS) || loading.has(sym)) continue
        await refreshSplits(sym)
      }
    })
  }, [key])
  return map
}

/** Splits of the chart symbol itself (Yahoo NSE / BSE tickers), loaded and checked on demand: needs no imported order. */
export function useChartSplits(symbol: string, key: string): Split[] | undefined {
  const map = useSplits((s) => s.map)
  const on = /^yahoo:.+\.(NS|BO)$/.test(symbol)
  useEffect(() => {
    if (!on) return
    ready ??= Promise.all([
      loadKv<Record<string, Split[]>>(KEY, {}),
      loadKv<Record<string, number>>(CHECKED_KEY, {})
    ]).then(([saved, checked]) => {
      const st = useSplits.getState()
      useSplits.setState({ map: { ...saved, ...st.map }, checked: { ...checked, ...st.checked } })
    })
    void ready.then(async () => {
      const at = useSplits.getState().checked[key]
      if ((at && Date.now() - at < RECHECK_MS) || loading.has(key)) return
      await refreshSplits(key)
    })
  }, [on, key])
  return on ? map[key] : undefined
}

function factorAt(list: Split[] | undefined, time: number): number {
  if (!list || !list.length) return 1
  const d = new Date((time + ORDER_TZ) * 1000).toISOString().slice(0, 10)
  return list.reduce((a, s) => (d < s.date ? a * s.ratio : a), 1)
}

/** Split-adjusts qty and price (ex-date orders count as post-split); the original values stay in orig. */
export function adjustOrders(orders: Order[], splits: Record<string, Split[]>): Order[] {
  return orders.map((o) => {
    const f = factorAt(splits[o.sym], o.time)
    if (f === 1) return o
    return {
      ...o,
      qty: Math.round(o.qty * f * 1e6) / 1e6,
      price: o.price / f,
      f,
      orig: { qty: o.qty, price: o.price }
    }
  })
}
