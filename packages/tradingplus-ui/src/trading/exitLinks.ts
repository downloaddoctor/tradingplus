// Emulated stop loss and target for brokers whose orders carry none (adapter exits=false: most Indian brokers, no hedging).
// The entry goes out as a plain order. No API is polled: the live price stream of the symbol is watched, and the broker is
// asked only when the price reaches a level that matters:
// - entry not filled yet: when the price reaches the entry level (a market entry: on the first tick);
// - exits armed: when the price reaches the stop loss or the target.
// Then the position is read; after the entry filled the opposite orders (target = LIMIT, stop loss = STOP) are sent, and once
// the position is flat the survivor is cancelled (OCO). While the price stays at a level and the read found nothing new,
// it is read again at most every RETRY_MS. Rules:
// - every order is sent once and never retried; a failed exit is reported loudly instead;
// - the watcher lives in this app: while it is closed, nothing watches (the exit orders already at the broker stay there);
// - a link caught mid-send after a reload is dropped, because what reached the broker is unknown.
import { market } from '@tradingplus/data-adapters'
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
  // entry order kind and level (none level = market)
  entryType?: Ticket['type']
  entryPrice?: number
  // net quantity of the instrument before the entry was sent
  base: number
  phase: 'entry' | 'arming' | 'armed'
  slId?: string
  tpId?: string
  // id of the waiting entry order at the broker, when the link was made for an existing order
  order?: string
  // consecutive reads that found the position closed
  zero?: number
  made: number
}

const KEY = 'exitLinks'
// day orders: a link older than this belongs to an expired session
const LIFE_MS = 20 * 3600 * 1000
// the least time between two reads for one link while its price level stays reached
const RETRY_MS = 5000
const EPS = 1e-6
const KEEP_OPEN = 'Stop loss / target are sent after the entry fills, by this app: keep it open'

let links: Link[] = []
let loading: Promise<void> | undefined
let busy = false
// open price streams, one per link
const feeds = new Map<string, () => void>()
const readAt = new Map<string, number>()

const save = (): void => void saveKv(KEY, links)
const held = (l: Link, net: number): number => (l.side === 'BUY' ? net - l.base : l.base - net)
const newId = (): string => Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
const probe = (l: Link): Ticket => ({
  sym: l.sym,
  side: l.side,
  type: 'MARKET',
  qty: l.qty,
  product: l.product
})

/** Reads the saved links; call once the app is up (placeWithExits calls it too). */
export function resumeExitLinks(): Promise<void> {
  loading ??= loadKv<Link[]>(KEY, [])
    .catch(() => [] as Link[])
    .then((saved) => {
      const now = Date.now()
      for (const l of Array.isArray(saved) ? saved : []) {
        if (l.phase === 'arming')
          firePriceToast(
            'Exit orders were being sent when the app closed: check your order book',
            l.sym
          )
        else if (now - l.made < LIFE_MS && !links.some((x) => x.id === l.id)) links.push(l)
      }
      save()
      start()
    })
  return loading
}

// true when the price has reached a level the broker has to be asked about
function reached(l: Link, p: number): boolean {
  const long = l.side === 'BUY'
  if (l.phase === 'entry') {
    if (l.entryPrice === undefined || l.entryType === 'MARKET') return true
    // a buy limit or a sell stop waits below the market; a buy stop or a sell limit above it
    const below = (l.entryType === 'LIMIT') === long
    return below ? p <= l.entryPrice : p >= l.entryPrice
  }
  if (l.phase !== 'armed') return false
  const hit = (level: number | undefined, against: boolean): boolean =>
    level !== undefined && (against === long ? p <= level : p >= level)
  return hit(l.sl, true) || hit(l.tp, false)
}

function onTick(l: Link, p: number): void {
  if (!(p > 0) || !reached(l, p)) return
  const now = Date.now()
  if (now - (readAt.get(l.id) ?? 0) < RETRY_MS) return
  readAt.set(l.id, now)
  void settle([l])
}

function watch(l: Link): void {
  if (feeds.has(l.id)) return
  const s = market.stream(l.sym, 60)
  if (!s) {
    firePriceToast('No live price for this symbol: stop loss / target cannot be watched', l.sym)
    return
  }
  feeds.set(
    l.id,
    s.open(
      (u) => onTick(l, 'bar' in u ? u.bar.close : u.price),
      () => undefined
    )
  )
}

function unwatch(id: string): void {
  feeds.get(id)?.()
  feeds.delete(id)
  readAt.delete(id)
}

function start(): void {
  for (const l of links) watch(l)
}

/** Stops every watch (tests, and when no link is left). */
export function haltExitLinks(): void {
  for (const id of [...feeds.keys()]) unwatch(id)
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

async function settle(list: Link[]): Promise<void> {
  if (busy) return
  busy = true
  try {
    const gone = new Set<string>()
    for (const l of list) {
      try {
        if (!(await step(l))) gone.add(l.id)
      } catch {
        // the broker could not be asked this time
      }
    }
    if (gone.size) {
      for (const id of gone) unwatch(id)
      links = links.filter((l) => !gone.has(l.id))
      save()
    }
  } finally {
    busy = false
  }
}

/** Reads every link now, whatever the price is (tests). The app itself only reads when the price reaches a level. */
export async function tickExitLinks(): Promise<void> {
  await settle([...links])
}

/** A stop loss / target order of an armed link was modified at the broker: the link follows its new price and id, so the OCO cancel still finds it. */
export function moveExit(m: BrokerModule, sym: string, k: 'sl' | 'tp', price: number): void {
  let hit = false
  for (const l of links) {
    if (l.broker !== m.id || l.sym !== sym || l.phase !== 'armed') continue
    const key = k === 'sl' ? 'slId' : 'tpId'
    const id = l[key]
    if (id !== undefined && m.emulated?.moved) l[key] = m.emulated.moved(id, price)
    l[k] = price
    hit = true
  }
  if (hit) save()
}

// the one check of a ticket's exits: a usable size, and the stop loss below (above for a sell) and the target above (below) the entry level
function checkExits(t: Ticket, ref: number | undefined): void {
  if (!(t.qty > 0)) throw new Error('Quantity must be above zero')
  if (ref === undefined) return
  if (!(ref > 0)) throw new Error('No price to check the stop loss / target against')
  const dir = t.side === 'BUY' ? 1 : -1
  if (t.sl !== undefined && (ref - t.sl) * dir <= 0)
    throw new Error('Stop loss must be ' + (dir > 0 ? 'below' : 'above') + ' the entry price')
  if (t.tp !== undefined && (t.tp - ref) * dir <= 0)
    throw new Error('Target must be ' + (dir > 0 ? 'above' : 'below') + ' the entry price')
}

// the entry level of a ticket for a link: a market entry has none
const levelOf = (t: Ticket): number | undefined => (t.type === 'MARKET' ? undefined : t.price)

// the one way a link is made and watched; order = the waiting entry order that already exists at the broker
function track(m: BrokerModule, t: Ticket, base: number, order?: string): void {
  const link: Link = {
    id: newId(),
    broker: m.id,
    sym: t.sym,
    side: t.side,
    qty: t.qty,
    product: t.product,
    sl: t.sl,
    tp: t.tp,
    entryType: t.type,
    entryPrice: levelOf(t),
    base,
    phase: 'entry',
    made: Date.now(),
    order
  }
  links.push(link)
  save()
  watch(link)
  firePriceToast(KEEP_OPEN, t.sym)
}

/** Creates, updates or removes the exits that follow a waiting entry order that already exists at the broker (edit from the order panel). */
export async function setOrderExits(m: BrokerModule, orderId: string, t: Ticket): Promise<void> {
  const em = m.emulated
  if (!em) {
    if (t.sl !== undefined || t.tp !== undefined)
      throw new Error('This broker cannot attach a stop loss or target to a waiting order')
    return
  }
  await resumeExitLinks()
  const old = links.find((l) => l.broker === m.id && l.order === orderId)
  if (t.sl === undefined && t.tp === undefined) {
    if (old && old.phase === 'entry') {
      unwatch(old.id)
      links = links.filter((l) => l !== old)
      save()
    }
    return
  }
  checkExits(t, t.price)
  if (old) {
    if (old.phase !== 'entry')
      throw new Error('The entry already filled: edit the position instead')
    Object.assign(old, {
      sl: t.sl,
      tp: t.tp,
      qty: t.qty,
      entryType: t.type,
      entryPrice: levelOf(t)
    })
    save()
    return
  }
  const base = await em.netQty(t)
  if (base === null)
    throw new Error('Cannot read your ' + m.id + ' position, so the exits cannot be tracked')
  track(m, t, base, orderId)
}

/** Sends the entry as a plain order and keeps its stop loss / target to send after the fill. */
export async function placeWithExits(m: BrokerModule, t: Ticket, ltp: number): Promise<void> {
  const em = m.emulated
  if (!em) throw new Error('This broker cannot hold a stop loss or target')
  await resumeExitLinks()
  checkExits(t, t.type === 'MARKET' ? ltp : (t.price ?? ltp))
  const base = await em.netQty(t)
  if (base === null)
    throw new Error(
      'Cannot read your ' + m.id + ' position, so the exits cannot be tracked: send without them'
    )
  // a rejected entry throws here and leaves no link behind
  await em.send({ ...t, sl: undefined, tp: undefined }, ltp)
  track(m, t, base)
}
