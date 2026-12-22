import { useCallback, useMemo } from 'react'
import { adjustOrders, useSplitsFor } from '../trading/splits'
import { createProjection } from '@tradingplus/chart-engine'
import type { Bar, Viewport } from '@tradingplus/chart-engine'
import { symKey } from '../trading/orders'
import { useOrders } from '../trading/ordersStore'
import { openLotsOf, tradesOf } from '../trading/positions'
import { useTrading } from '../trading/trading'
import { useAdapter } from '../trading/tradingLayer'
import { instrumentKey } from '@tradingplus/data-adapters'
import { useFills } from '../trading/fills'
import { pnlColor } from './uniform'
import { execPainter, paintTrip } from './execPaint'
import { useScenePaint } from './SceneCanvas'
import type { ScenePainter } from './SceneCanvas'

interface OrdersOverlayProps {
  bars: Bar[]
  viewport: Viewport
  symbol: string
}

const rtOf = (b: Bar) => b.rt ?? b.time

// last bar whose wall-clock time is <= t
function barAt(bars: Bar[], t: number): number {
  let lo = 0
  let hi = bars.length
  while (lo < hi) {
    const m = (lo + hi) >> 1
    if (rtOf(bars[m]) <= t) lo = m + 1
    else hi = m
  }
  return lo - 1
}

/** Imported and live broker orders of the open symbol: same arrow as the paper executions (accent under the low for buys, red over the high for sells). */
export function OrdersOverlay({ bars, viewport, symbol }: OrdersOverlayProps) {
  const live = useFills(symbol)
  const raw = useOrders((s) => s.orders)
  const adapter = useAdapter()
  const marks = useTrading((s) => adapter.marksOf(s.paper))
  const closedAll = useTrading((s) => s.paper.closed)
  const closed = adapter.kind === 'paper' ? closedAll : undefined

  const splits = useSplitsFor([symKey(symbol.slice(symbol.indexOf(':') + 1))])
  // imported orders carry a bare symbol, live executions an instrument id
  const orders0 = useMemo(() => {
    const key = symKey(symbol.slice(symbol.indexOf(':') + 1))
    const id = instrumentKey(symbol)
    return [
      ...adjustOrders(raw, splits).filter((o) => o.sym === key),
      ...live.filter((o) => instrumentKey(o.sym) === id)
    ]
  }, [raw, splits, live, symbol])
  // the candles may sit on the other side of a split than the adjusted order price: draw at the broker price when that is the one on the bar
  const orders = useMemo(
    () =>
      orders0.map((o) => {
        if (!o.orig) return o
        const i = barAt(bars, o.time)
        if (i < 0) return o
        const b = bars[i]
        const near = (v: number) => v >= b.low * 0.9 && v <= b.high * 1.1
        return !near(o.price) && near(o.orig.price) ? { ...o, price: o.orig.price } : o
      }),
    [orders0, bars]
  )
  // one list for every account: imported and live orders plus the demo account's executions, all drawn the same way
  const execs = useMemo(() => {
    const paper = marks
      .filter((m) => m.sym === symbol)
      .map((m) => ({ side: m.side, qty: m.qty, price: m.price, time: m.time }))
    return [...orders, ...paper] as {
      side: 'BUY' | 'SELL'
      qty?: number
      price?: number
      time: number
    }[]
  }, [orders, marks, symbol])
  // round trips of imported and live orders (already filtered to this symbol): each closing order paired FIFO with the lots it closes
  const brokerTrips = useMemo(
    () => tradesOf(orders).map((t) => ({ ...t, sym: symbol })),
    [orders, symbol]
  )
  const rounds = useMemo(() => [...(closed ?? []), ...brokerTrips], [closed, brokerTrips])
  // still open: the demo position, and the FIFO lots left of imported and live orders
  const paperPos = useTrading((s) =>
    adapter.kind === 'paper' ? s.paper.positions[symbol] : undefined
  )
  const opens = useMemo(() => {
    const out: { entry: number; time: number; dir: number; qty: number }[] = []
    if (paperPos)
      out.push({
        entry: paperPos.avg,
        time: paperPos.time ?? Math.floor(Date.now() / 1000),
        dir: Math.sign(paperPos.qty),
        qty: Math.abs(paperPos.qty)
      })
    for (const lots of openLotsOf(orders).values())
      for (const l of lots)
        out.push({ entry: l.price, time: l.time, dir: l.side === 'BUY' ? 1 : -1, qty: l.qty })
    return out
  }, [paperPos, orders])
  const paint = useCallback<ScenePainter>(
    (ctx, width, height) => {
      const n = bars.length
      if (n < 2) return
      const p = createProjection(width, height, viewport)
      // finished trades (paper, imported reports, live broker history): a level line from the entry to the exit time, then a plumb line to the exit price (no diagonal)
      // open positions run to the newest candle, valued at its close
      const last = bars[n - 1]
      const running = opens.map((o) => ({
        sym: symbol,
        entry: o.entry,
        exit: last.close,
        entryTime: o.time,
        time: rtOf(last),
        pnl: (last.close - o.entry) * o.dir * o.qty
      }))
      for (const t of [...rounds, ...running]) {
        if (t.sym !== symbol || !Number.isFinite(t.entry) || !Number.isFinite(t.exit)) continue
        const ie = Math.max(0, barAt(bars, t.entryTime ?? t.time))
        const ix = Math.max(0, barAt(bars, t.time))
        const x1 = p.x(bars[ie].time)
        const x2 = p.x(bars[ix].time)
        if (x2 < 0 || x1 > width) continue
        const y1 = p.y(t.entry)
        const y2 = p.y(t.exit)
        paintTrip(ctx, x1, y1, x2, y2, pnlColor(t.pnl))
      }
      if (execs.length === 0) return
      const proj = p
      const step = rtOf(bars[n - 1]) - rtOf(bars[n - 2])
      const visible = Math.max(
        1,
        Math.round((viewport.right - viewport.left) / (bars[1].time - bars[0].time))
      )
      const cw = width / visible
      const mark = execPainter(ctx, proj, cw)
      for (const o of execs) {
        const i = barAt(bars, o.time)
        if (i < 0 || (i === n - 1 && o.time >= rtOf(bars[i]) + step)) continue
        const b = bars[i]
        if (b.time < viewport.left || b.time > viewport.right) continue
        mark(b, o.side, o.qty, o.price)
      }
    },
    [bars, viewport, symbol, execs, rounds, opens]
  )
  useScenePaint(4, paint)
  return null
}
