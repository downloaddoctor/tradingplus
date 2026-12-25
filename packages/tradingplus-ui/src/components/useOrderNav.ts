import { useCallback, useEffect, useMemo, useRef } from 'react'
import type { MutableRefObject } from 'react'
import type { Bar } from '@tradingplus/chart-engine'
import { instrumentId, instrumentKey } from '@tradingplus/data-adapters'
import { nativeStep } from '../bars/remoteData'
import type { Remote } from '../bars/remoteData'
import { useOrders } from '../trading/tradingApi'
import { adjustOrders, useSplits } from '../trading/tradingApi'
import type { Order } from '../trading/tradingApi'
import { useNotes } from '../workspace/notesStore'
import type { NavKind } from './LabelNav'

interface Deps {
  symbolName: string
  chartKey: string
  timeframe: number
  displayBars: Bar[]
  baseLen: number
  olderTick: number
  navKind: NavKind
  historyMax: number
  displayBarsRef: MutableRefObject<Bar[]>
  timeframeRef: MutableRefObject<number>
  remoteRef: MutableRefObject<Remote | null>
  pendingRef: MutableRefObject<string | null>
  initKeyRef: MutableRefObject<number | null>
  openRemoteRef: MutableRefObject<(id: string) => Promise<void>>
  changeTimeframe: (tf: number) => void
  goToLabel: (t: number) => void
  setNavKind: (k: NavKind) => void
  setLabelSrc: (id: string) => void
}

const yahooId = (sym: string) => instrumentId('yahoo', sym + (/^\d+$/.test(sym) ? '.BO' : '.NS'))

// Index of the last bar whose time is <= t (bars sorted by time), or -1 when t precedes them all.
function barAtOrBefore(bs: Bar[], t: number): number {
  let lo = 0
  let hi = bs.length
  while (lo < hi) {
    const m = (lo + hi) >> 1
    if ((bs[m].rt ?? bs[m].time) <= t) lo = m + 1
    else hi = m
  }
  return lo - 1
}

// Navigator 'Orders' / 'Notes' sources and the jump-to-order flow (opens the order's symbol and interval first when another one is shown).
export function useOrderNav(d: Deps) {
  const { chartKey, symbolName, displayBars, goToLabel } = d
  const pendingGoRef = useRef<{ sym: string; time: number } | null>(null)
  const changeRef = useRef(d.changeTimeframe)
  changeRef.current = d.changeTimeframe

  const jumpToTime = useCallback(
    (t: number) => {
      const bs = d.displayBarsRef.current
      if (bs.length > 0) goToLabel(bs[Math.max(0, barAtOrBefore(bs, t))].time)
    },
    [goToLabel]
  )
  const onGoOrder = useCallback(
    (o: Order) => {
      // paper and live orders carry an instrument id, imported ones a bare symbol
      const isId = o.sym.includes(':')
      // the older the order, the coarser the interval: 1w 1m, 1mo 5m, 3mo 15m, 1y 1h, older 1d
      const ageDays = (Date.now() / 1000 - o.time) / 86400
      const tf =
        ageDays <= 7
          ? 60
          : ageDays <= 30
            ? 300
            : ageDays <= 91
              ? 900
              : ageDays <= 365
                ? 3600
                : 86400
      if (isId ? instrumentKey(o.sym) === instrumentKey(symbolName) : o.sym === chartKey) {
        if (d.timeframeRef.current !== tf) {
          pendingGoRef.current = { sym: o.sym, time: o.time }
          changeRef.current(tf)
          return
        }
        jumpToTime(o.time)
        return
      }
      pendingGoRef.current = { sym: o.sym, time: o.time }
      changeRef.current(tf)
      void d.openRemoteRef.current(isId ? o.sym : yahooId(o.sym))
    },
    [symbolName, chartKey, jumpToTime]
  )
  useEffect(() => {
    const p = pendingGoRef.current
    if (
      !p ||
      (p.sym !== chartKey && instrumentKey(p.sym) !== instrumentKey(symbolName)) ||
      displayBars.length < 2
    )
      return
    const rem = d.remoteRef.current
    // the symbol or interval switch is still settling: wait for the matching data
    if (rem && (d.pendingRef.current || d.initKeyRef.current === null)) return
    if (rem && rem.step !== nativeStep(rem.id, d.timeframe)) return
    const first = displayBars[0].rt ?? displayBars[0].time
    if (rem && p.time < first && !rem.done && d.baseLen < d.historyMax) {
      // the order is older than the loaded candles: park the view on the oldest one so the older-history
      // loader fetches more; this effect runs again after every chunk (displayBars / olderTick change)
      goToLabel(displayBars[0].time)
      return
    }
    pendingGoRef.current = null
    jumpToTime(p.time)
  }, [
    chartKey,
    symbolName,
    displayBars,
    d.baseLen,
    d.timeframe,
    d.olderTick,
    jumpToTime,
    goToLabel
  ])

  // one source per symbol; the open symbol's times are chart bar times, others stay wall-clock
  const allOrders = useOrders((s) => s.orders)
  const splitMap = useSplits((s) => s.map)
  const orderSources = useMemo(() => {
    const by = new Map<string, number[]>()
    for (const o of allOrders) {
      let t = o.time
      if (o.sym === chartKey) {
        if (displayBars.length < 2) continue
        const i = barAtOrBefore(displayBars, t)
        if (i < 0) continue
        t = displayBars[i].time
      }
      const a = by.get(o.sym)
      if (a) a.push(t)
      else by.set(o.sym, [t])
    }
    const net = new Map<string, number>()
    for (const o of adjustOrders(allOrders, splitMap))
      net.set(o.sym, (net.get(o.sym) ?? 0) + (o.side === 'BUY' ? o.qty : -o.qty))
    const isOpenSym = (s: string) => Math.abs(net.get(s) ?? 0) > 1e-6
    const out = [...by].map(([sym, ts]) => ({
      id: sym,
      title: sym + ' (' + ts.length + ')',
      times: [...new Set(ts)].sort((a, b) => a - b)
    }))
    out.sort(
      (a, b) =>
        (isOpenSym(a.id) ? 0 : 1) - (isOpenSym(b.id) ? 0 : 1) ||
        (a.id === chartKey ? 0 : 1) - (b.id === chartKey ? 0 : 1) ||
        a.id.localeCompare(b.id)
    )
    return out
  }, [allOrders, splitMap, displayBars, chartKey])

  const allNotes = useNotes((s) => s.notes)
  const noteSources = useMemo(() => {
    const ts = allNotes
      .filter((n) => n.sym === symbolName)
      .map((n) => n.time)
      .sort((a, b) => a - b)
    return ts.length
      ? [{ id: 'notes', title: 'Notes (' + ts.length + ')', times: [...new Set(ts)] }]
      : []
  }, [allNotes, symbolName])

  const openOrderSym = useCallback((sym: string) => {
    const list = useOrders.getState().orders.filter((o) => o.sym === sym)
    if (list.length === 0) return
    pendingGoRef.current = { sym, time: list[list.length - 1].time }
    changeRef.current(86400)
    void d.openRemoteRef.current(yahooId(sym))
  }, [])
  const { navKind, setNavKind, setLabelSrc } = d
  const onNavSelect = useCallback(
    (id: string) => {
      if (navKind === 'orders') {
        if (id !== chartKey) openOrderSym(id)
        return
      }
      setLabelSrc(id)
    },
    [navKind, chartKey, openOrderSym, setLabelSrc]
  )
  const onNavKind = useCallback(
    (k: NavKind) => {
      setNavKind(k)
      if (k === 'orders' && orderSources.length > 0 && !orderSources.some((s) => s.id === chartKey))
        openOrderSym(orderSources[0].id)
    },
    [orderSources, chartKey, openOrderSym, setNavKind]
  )
  return { orderSources, noteSources, onGoOrder, onNavSelect, onNavKind }
}
