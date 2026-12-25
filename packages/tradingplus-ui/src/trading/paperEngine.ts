// Pure paper-trading engine (no imports, so it stays pure: test/paperEngine.test.ts runs it directly).
export type Side = 'BUY' | 'SELL'

interface PaperOrder {
  id: string
  sym: string
  side: Side
  type: 'LIMIT' | 'STOP'
  qty: number
  price: number
  sl?: number
  tp?: number
}

interface PaperPos {
  // signed: negative = short
  qty: number
  avg: number
  sl?: number
  tp?: number
  // opened at, seconds
  time?: number
}

interface ClosedTrade {
  entryTime?: number
  id: string
  sym: string
  // direction of the position that was closed
  side: Side
  qty: number
  entry: number
  exit: number
  pnl: number
  // seconds
  time: number
}

export interface PaperState {
  // finished trades, newest last
  closed?: ClosedTrade[]
  orders: PaperOrder[]
  positions: Record<string, PaperPos>
  realized: number
  // executions, drawn as arrows on the chart (time in seconds)
  marks?: { sym: string; side: Side; time: number; qty?: number; price?: number }[]
}

export const emptyPaper = (): PaperState => ({ orders: [], positions: {}, realized: 0 })

const EPS = 1e-9

/** Error text when stop loss / target sit on the wrong side of the entry price, else null. */
export function levelError(side: Side, ref: number, sl?: number, tp?: number): string | null {
  const dir = side === 'BUY' ? 1 : -1
  if (sl !== undefined && !((ref - sl) * dir > 0))
    return 'Stop loss must be ' + (dir > 0 ? 'below' : 'above') + ' the entry price'
  if (tp !== undefined && !((tp - ref) * dir > 0))
    return 'Target must be ' + (dir > 0 ? 'above' : 'below') + ' the entry price'
  return null
}

/** The order type that waits at this price: the other one would fill at once. */
export function restingType(side: Side, price: number, ltp: number): 'LIMIT' | 'STOP' {
  return (ltp - price) * (side === 'BUY' ? 1 : -1) >= 0 ? 'LIMIT' : 'STOP'
}

export function fill(
  s: PaperState,
  sym: string,
  side: Side,
  qty: number,
  price: number,
  sl?: number,
  tp?: number
): PaperState {
  const pos = s.positions[sym]
  const signed = side === 'BUY' ? qty : -qty
  const positions = { ...s.positions }
  let realized = s.realized
  let done: ClosedTrade | undefined
  if (!pos) {
    positions[sym] = { qty: signed, avg: price, sl, tp, time: Math.floor(Date.now() / 1000) }
  } else if (Math.sign(pos.qty) === Math.sign(signed)) {
    const total = pos.qty + signed
    positions[sym] = {
      qty: total,
      avg: (pos.avg * pos.qty + price * signed) / total,
      sl: sl ?? pos.sl,
      tp: tp ?? pos.tp,
      time: pos.time
    }
  } else {
    const closed = Math.min(Math.abs(pos.qty), qty)
    realized += (price - pos.avg) * closed * Math.sign(pos.qty)
    done = {
      id: Date.now().toString(36) + '-' + sym + '-' + (s.closed?.length ?? 0),
      sym,
      side: pos.qty > 0 ? 'BUY' : 'SELL',
      qty: closed,
      entry: pos.avg,
      entryTime: pos.time,
      exit: price,
      pnl: (price - pos.avg) * closed * Math.sign(pos.qty),
      time: Math.floor(Date.now() / 1000)
    }
    const left = pos.qty + signed
    if (Math.abs(left) < EPS) delete positions[sym]
    else if (Math.sign(left) === Math.sign(pos.qty)) positions[sym] = { ...pos, qty: left }
    else positions[sym] = { qty: left, avg: price, sl, tp, time: Math.floor(Date.now() / 1000) }
  }
  const marks = [...(s.marks ?? []), { sym, side, qty, price, time: Math.floor(Date.now() / 1000) }]
  const closedList = done ? [...(s.closed ?? []), done].slice(-500) : s.closed
  return { ...s, positions, realized, marks: marks.slice(-200), closed: closedList }
}

/**
 * Applies one candle's range (low to high) of a symbol: stop loss / target of an open position first (the stop wins when
 * both sit inside the candle), then resting orders. Fills happen at the level that was touched, not at the last price.
 * Used to catch up on candles the app did not see (hidden tab). Returns s itself when nothing happened.
 */
export function sweepBar(s: PaperState, sym: string, lo: number, hi: number): PaperState {
  let out = s
  const p = s.positions[sym]
  if (p) {
    const dir = Math.sign(p.qty)
    const stopped = p.sl !== undefined && (dir > 0 ? lo <= p.sl : hi >= p.sl)
    const target = p.tp !== undefined && (dir > 0 ? hi >= p.tp : lo <= p.tp)
    if (stopped || target) {
      const level = (stopped ? p.sl : p.tp) as number
      out = fill(out, sym, dir > 0 ? 'SELL' : 'BUY', Math.abs(p.qty), level)
    }
  }
  for (const o of s.orders) {
    if (o.sym !== sym) continue
    const buy = o.side === 'BUY'
    const touched =
      o.type === 'LIMIT'
        ? buy
          ? lo <= o.price
          : hi >= o.price
        : buy
          ? hi >= o.price
          : lo <= o.price
    if (!touched) continue
    out = { ...out, orders: out.orders.filter((x) => x.id !== o.id) }
    out = fill(out, sym, o.side, o.qty, o.price, o.sl, o.tp)
  }
  return out
}

/** Applies one price: triggers resting orders, then stop loss / target. Returns s itself when nothing happened. */
export function tick(s: PaperState, sym: string, ltp: number): PaperState {
  let out = s
  for (const o of s.orders) {
    if (o.sym !== sym) continue
    const dir = o.side === 'BUY' ? 1 : -1
    const hit = o.type === 'LIMIT' ? (o.price - ltp) * dir >= 0 : (ltp - o.price) * dir >= 0
    if (!hit) continue
    out = { ...out, orders: out.orders.filter((x) => x.id !== o.id) }
    out = fill(out, sym, o.side, o.qty, ltp, o.sl, o.tp)
  }
  const p = out.positions[sym]
  if (p) {
    const dir = Math.sign(p.qty)
    const stopped = p.sl !== undefined && (p.sl - ltp) * dir >= 0
    const target = p.tp !== undefined && (ltp - p.tp) * dir >= 0
    if (stopped || target) out = fill(out, sym, dir > 0 ? 'SELL' : 'BUY', Math.abs(p.qty), ltp)
  }
  return out
}
