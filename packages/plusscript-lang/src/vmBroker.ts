// Strategy order simulation for the VM: pending orders, exit brackets, the single open position and closed trades.
import type { SeriesData, TradeRec } from './vmTypes'

interface Order {
  kind: string
  id: string
  dir: number
  qty: number
  limit?: number
  stop?: number
  part?: boolean
}

export interface Broker {
  trades: TradeRec[]
  orders: Order[]
  exits: Array<{ from: string; stop: number; limit: number }>
  pos: number
  posId: string
  entryPx: number
  entryBar: number
  // strategy() costs: commission = percent of notional per side, slippage = price units per fill.
  commissionPct: number
  slippage: number
  capital: number
  sizePct: number
  // strategy(volume_limit_pct=): max percent of a bar's volume one entry may fill per bar; the
  // remainder stays pending and fills on later bars (0 = unlimited, no partial fills).
  volLimit: number
}

export const createBroker = (): Broker => ({
  trades: [],
  orders: [],
  exits: [],
  pos: 0,
  posId: '',
  entryPx: 0,
  entryBar: 0,
  commissionPct: 0,
  slippage: 0,
  capital: 0,
  sizePct: 0,
  volLimit: 0
})

// The scalar state kept in resume snapshots (the arrays are snapshotted by the VM).
export const brokerScalars = (b: Broker) => ({
  pos: b.pos,
  posId: b.posId,
  entryPx: b.entryPx,
  entryBar: b.entryBar,
  commissionPct: b.commissionPct,
  slippage: b.slippage,
  volLimit: b.volLimit,
  capital: b.capital,
  sizePct: b.sizePct
})

export function restoreScalars(b: Broker, s: Partial<ReturnType<typeof brokerScalars>>): void {
  b.pos = s.pos as number
  b.posId = s.posId as string
  b.entryPx = s.entryPx as number
  b.entryBar = s.entryBar as number
  b.commissionPct = s.commissionPct ?? 0
  b.slippage = s.slippage ?? 0
  b.volLimit = s.volLimit ?? 0
  b.capital = s.capital ?? 0
  b.sizePct = s.sizePct ?? 0
}

export const openPosition = (b: Broker) =>
  b.pos !== 0
    ? {
        id: b.posId,
        dir: Math.sign(b.pos),
        qty: Math.abs(b.pos),
        entryBar: b.entryBar,
        entryPrice: b.entryPx
      }
    : null

// volume limit percent per bar (0 = unlimited), commission percent per side, slippage in price units
export function configureBroker(
  b: Broker,
  volumeLimit: unknown,
  commission: number,
  slippage: number,
  capital: number,
  sizePct: number
): void {
  const vlp = Number(volumeLimit)
  b.volLimit = Number.isFinite(vlp) ? Math.min(100, Math.max(0, vlp)) : 0
  b.commissionPct = Number.isFinite(commission) ? Math.max(0, commission) : 0
  b.slippage = Number.isFinite(slippage) ? Math.max(0, slippage) : 0
  b.sizePct = Number.isFinite(sizePct) ? Math.min(100, Math.max(0, sizePct)) : 0
  b.capital = Number.isFinite(capital) ? Math.max(0, capital) : 0
}

export function submitOrder(
  b: Broker,
  kind: string,
  id: string,
  dir: number,
  qty: number,
  limit: number,
  stop: number
): void {
  if (kind === 'exit') {
    // id = from_entry, dir = stop price, qty = limit price (NaN = unset)
    const ei = b.exits.findIndex((x) => x.from === id)
    const rec = { from: id, stop: dir, limit: qty }
    if (ei >= 0) b.exits[ei] = rec
    else b.exits.push(rec)
  } else if (kind === 'entryx') {
    // a new resting entry with the same id replaces the pending one
    const oi = b.orders.findIndex((x) => x.kind === 'entry' && x.id === id)
    if (oi >= 0) b.orders.splice(oi, 1)
    b.orders.push({ kind: 'entry', id, dir, qty, limit, stop })
  } else b.orders.push({ kind, id, dir, qty })
}

function closePos(b: Broker, px: number, cur: number): void {
  if (b.pos === 0) return
  const ex = px - Math.sign(b.pos) * b.slippage
  const fee = ((b.entryPx + ex) * Math.abs(b.pos) * b.commissionPct) / 100
  b.trades.push({
    id: b.posId,
    dir: b.pos > 0 ? 1 : -1,
    qty: Math.abs(b.pos),
    entryBar: b.entryBar,
    entryPrice: b.entryPx,
    exitBar: cur,
    exitPrice: ex,
    pnl: (ex - b.entryPx) * b.pos - fee,
    fee
  })
  b.pos = 0
}

// quantities are lots: multiples of 0.01, minimum 0.01
const lot = (x: number): number => Math.floor(x * 100 + 1e-9) / 100

// Fills pending orders at the open of bar cur, then checks the exit brackets against its range.
export function fillOrders(b: Broker, data: SeriesData | undefined, cur: number): void {
  if (!data) return
  const { orders, exits, trades } = b
  const px = data.open[cur]
  if (orders.length === 0 && exits.length === 0) return
  const pending: Order[] = []
  for (const o of orders) {
    if (o.kind === 'entry') {
      if (o.part) {
        // carried remainder of a volume-limited entry: only valid while its own position is open
        if (b.pos === 0 || Math.sign(b.pos) !== o.dir || b.posId !== o.id) continue
      } else if (b.pos !== 0 && Math.sign(b.pos) === o.dir) continue
      let fpx = px
      const hasLim = o.limit !== undefined && !Number.isNaN(o.limit)
      const hasStp = o.stop !== undefined && !Number.isNaN(o.stop)
      if (hasLim || hasStp) {
        // Resting entry: stays pending until a bar trades through its price (gap-aware fill).
        const hi = data.high[cur]
        const lo = data.low[cur]
        let f = NaN
        if (o.dir > 0) {
          if (hasStp && hi >= (o.stop as number)) f = Math.max(px, o.stop as number)
          else if (hasLim && lo <= (o.limit as number)) f = Math.min(px, o.limit as number)
        } else {
          if (hasStp && lo <= (o.stop as number)) f = Math.min(px, o.stop as number)
          else if (hasLim && hi >= (o.limit as number)) f = Math.max(px, o.limit as number)
        }
        if (Number.isNaN(f)) {
          pending.push(o)
          continue
        }
        fpx = f
      }
      const cap = b.volLimit > 0 ? (data.volume[cur] * b.volLimit) / 100 : Infinity
      let want = o.qty
      if (!o.part && b.sizePct > 0) {
        const eq = b.capital + trades.reduce((a, t) => a + t.pnl, 0)
        want = Math.max(0, (eq * b.sizePct) / 100 / fpx)
      }
      want = want > 0 ? Math.max(0.01, lot(want)) : 0
      const q = lot(Math.min(want, cap))
      if (!(q > 0)) {
        pending.push(o)
        continue
      }
      if (o.part) {
        // add the next slice to the open position at the volume-weighted average price
        const ef = fpx + o.dir * b.slippage
        b.entryPx = (b.entryPx * Math.abs(b.pos) + ef * q) / (Math.abs(b.pos) + q)
        b.pos = Math.round((b.pos + o.dir * q) * 100) / 100
      } else {
        closePos(b, fpx, cur)
        b.pos = o.dir * q
        b.posId = o.id
        b.entryPx = fpx + o.dir * b.slippage
        b.entryBar = cur
      }
      if (q < want) pending.push({ ...o, qty: Math.round((want - q) * 100) / 100, part: true })
    } else if (o.kind === 'close') {
      if (b.pos !== 0 && b.posId === o.id) closePos(b, px, cur)
    } else closePos(b, px, cur)
  }
  orders.length = 0
  for (const p of pending) orders.push(p)
  if (b.pos !== 0 && exits.length > 0) {
    const hi = data.high[cur]
    const lo = data.low[cur]
    for (let k = 0; k < exits.length; k++) {
      const x = exits[k]
      if (x.from !== '' && x.from !== b.posId) continue
      let fill = NaN
      if (b.pos > 0) {
        if (!Number.isNaN(x.stop) && lo <= x.stop) fill = Math.min(px, x.stop)
        else if (!Number.isNaN(x.limit) && hi >= x.limit) fill = Math.max(px, x.limit)
      } else {
        if (!Number.isNaN(x.stop) && hi >= x.stop) fill = Math.max(px, x.stop)
        else if (!Number.isNaN(x.limit) && lo <= x.limit) fill = Math.min(px, x.limit)
      }
      if (!Number.isNaN(fill)) {
        closePos(b, fill, cur)
        exits.splice(k, 1)
        break
      }
    }
  }
}
