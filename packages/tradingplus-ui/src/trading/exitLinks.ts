// Emulated stop loss and target for brokers whose orders carry none (adapter exits=false: most Indian brokers, no hedging).
// The entry goes out as a plain order. This watcher reads the position; once the entry filled it sends the opposite orders
// (target = LIMIT, stop loss = STOP), and once one of them filled it cancels the other (OCO). Rules:
// - every order is sent once and never retried; a failed exit is reported loudly instead;
// - the watcher lives in this app: while it is closed, nothing watches (the exit orders already at the broker stay there);
// - a link caught mid-send after a reload is dropped, because what reached the broker is unknown.
import { loadKv, saveKv } from '../data/storage'
import { firePriceToast } from '../alerts/toastEvents'
import { getBrokerModule } from './brokers/registry'
import type { BrokerModule, EmulatedExits } from './brokers/registry'
import type { Ticket } from './trading'

interface Link {
  id: string
  broker: string
  sym: string
  side: Ticket['side']
  qty: number
  product: Ticket['product']
  sl?: number
  tp?: number
  // net quantity of the instrument before the entry was sent
  base: number
  phase: 'entry' | 'arming' | 'armed'
  slId?: string
  tpId?: string
  // consecutive reads that found the position closed
  zero?: number
  made: number
}

const KEY = 'exitLinks'
const TICK_MS = 4000
// day orders: a link older than this belongs to an expired session
const LIFE_MS = 20 * 3600 * 1000
const EPS = 1e-6

let links: Link[] = []
let loading: Promise<void> | undefined
let timer: ReturnType<typeof setInterval> | null = null
let busy = false

const save = (): void => void saveKv(KEY, links)
const held = (l: Link, net: number): number => (l.side === 'BUY' ? net - l.base : l.base - net)
const probe = (l: Link): Ticket => ({
  sym: l.sym,
  side: l.side,
  type: 'MARKET',
  qty: l.qty,
  product: l.product
})

/** Reads the saved links; call once the app is up (placeWithExits calls it too). */
export function resumeExitLinks(): Promise<void> {
  loading ??= loadKv<Link[]>(KEY, []).then((saved) => {
    const now = Date.now()
    for (const l of saved) {
      if (l.phase === 'arming')
        firePriceToast(
          'Exit orders were being sent when the app closed: check your order book',
          l.sym
        )
      else if (now - l.made < LIFE_MS) links.push(l)
    }
    save()
    start()
  })
  return loading
}

function start(): void {
  if (timer || links.length === 0) return
  timer = setInterval(() => void tickExitLinks(), TICK_MS)
}

/** Stops the watcher (tests, and when no link is left). */
export function haltExitLinks(): void {
  if (timer) clearInterval(timer)
  timer = null
}

async function arm(l: Link, m: EmulatedExits): Promise<void> {
  const opp: Ticket['side'] = l.side === 'BUY' ? 'SELL' : 'BUY'
  const send = async (type: 'LIMIT' | 'STOP', price: number, name: string) => {
    try {
      return await m.send(
        { sym: l.sym, side: opp, type, qty: l.qty, price, product: l.product },
        price
      )
    } catch (e) {
      firePriceToast(
        name + ' NOT placed: ' + (e as Error).message + '. Protect the position yourself.',
        l.sym
      )
      return undefined
    }
  }
  if (l.sl !== undefined) l.slId = await send('STOP', l.sl, 'Stop loss')
  if (l.tp !== undefined) l.tpId = await send('LIMIT', l.tp, 'Target')
  l.phase = 'armed'
  save()
}

// true = keep watching
async function step(l: Link): Promise<boolean> {
  if (Date.now() - l.made > LIFE_MS) {
    firePriceToast('Stop loss / target watch ended (session over)', l.sym)
    return false
  }
  const m = getBrokerModule(l.broker)?.emulated
  if (!m) return false
  const net = await m.netQty(probe(l))
  if (net === null) return true
  const got = held(l, net)
  if (l.phase === 'entry') {
    if (got + EPS < l.qty) return true
    l.phase = 'arming'
    save()
    await arm(l, m)
    if (l.slId === undefined && l.tpId === undefined) return false
    firePriceToast('Entry filled: stop loss / target orders sent', l.sym)
    return true
  }
  if (got > EPS) {
    l.zero = 0
    return true
  }
  // an empty position book can be a one-off blank reply: two reads in a row before anything is cancelled
  l.zero = (l.zero ?? 0) + 1
  if (l.zero < 2) return true
  const ids = [l.slId, l.tpId].filter((id): id is string => !!id)
  await Promise.all(
    ids.map((id) =>
      m
        .cancel(id)
        .catch(() =>
          firePriceToast('Could not cancel the other exit order: check your order book', l.sym)
        )
    )
  )
  firePriceToast('Position closed: the other exit order was cancelled', l.sym)
  return false
}

/** One round over every link. */
export async function tickExitLinks(): Promise<void> {
  if (busy) return
  busy = true
  try {
    const gone = new Set<string>()
    for (const l of [...links]) {
      try {
        if (!(await step(l))) gone.add(l.id)
      } catch {
        // the broker could not be asked this round
      }
    }
    if (gone.size) {
      links = links.filter((l) => !gone.has(l.id))
      save()
    }
    if (links.length === 0) haltExitLinks()
  } finally {
    busy = false
  }
}

/** Sends the entry as a plain order and keeps its stop loss / target to send after the fill. */
export async function placeWithExits(m: BrokerModule, t: Ticket, ltp: number): Promise<void> {
  const em = m.emulated
  if (!em) throw new Error('This broker cannot hold a stop loss or target')
  await resumeExitLinks()
  const ref = t.type === 'MARKET' ? ltp : (t.price ?? ltp)
  const dir = t.side === 'BUY' ? 1 : -1
  if (t.sl !== undefined && (ref - t.sl) * dir <= 0)
    throw new Error('Stop loss must be ' + (dir > 0 ? 'below' : 'above') + ' the entry price')
  if (t.tp !== undefined && (t.tp - ref) * dir <= 0)
    throw new Error('Target must be ' + (dir > 0 ? 'above' : 'below') + ' the entry price')
  const base = await em.netQty(t)
  if (base === null)
    throw new Error(
      'Cannot read your ' + m.id + ' position, so the exits cannot be tracked: send without them'
    )
  // a rejected entry throws here and leaves no link behind
  await em.send({ ...t, sl: undefined, tp: undefined }, ltp)
  links.push({
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    broker: m.id,
    sym: t.sym,
    side: t.side,
    qty: t.qty,
    product: t.product,
    sl: t.sl,
    tp: t.tp,
    base,
    phase: 'entry',
    made: Date.now()
  })
  save()
  start()
  firePriceToast(
    'Stop loss / target are sent after the entry fills, by this app: keep it open',
    t.sym
  )
}
