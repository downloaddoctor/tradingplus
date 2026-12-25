// Emulated stop loss and target for brokers whose orders carry none (adapter exits=false: most Indian brokers, no hedging).
// The entry goes out as a plain order. No API is polled: the live price stream of the symbol is watched, and the broker is
// asked only when the price reaches a level that matters:
// - entry not filled yet: when the price reaches the entry level (a market entry: on the first tick);
// - exits armed: when the price reaches the stop loss or the target.
// Then the position is read; after the entry filled the levels are only held here (the broker never gets a stop or target order), and when the price reaches one the position is closed with one MARKET order. Once
// the position is flat the watch ends, with nothing to cancel. While the price stays at a level and the read found nothing new,
// it is read again at most every RETRY_MS. Rules:
// - an entry is sent once and never retried; a failed close is retried (it re-reads the position first, so it never closes twice) up to MAX_CLOSE_TRIES times, then reported loudly;
// - the watcher lives in this app: while it is closed, nothing protects the position, and a price gap can skip a level before the close goes out;
// - a link caught mid-send after a reload is dropped, because what reached the broker is unknown.
import { market } from '@tradingplus/data-adapters'
import { loadKv, saveKv } from '../data/storage'
import { heldToast, rejectToast } from '../alerts/toastBuilders'
import { getBrokerModule } from './brokers/registry'
import type { BrokerModule } from './brokers/registry'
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
  // id of the waiting entry order at the broker, when the link was made for an existing order
  order?: string
  // consecutive reads that found the position closed
  zero?: number
  fails?: number
  made: number
}

const KEY = 'exitLinks'
// day orders: a link older than this belongs to an expired session
const LIFE_MS = 20 * 3600 * 1000
// the least time between two reads for one link while its price level stays reached
const RETRY_MS = 5000
const MAX_CLOSE_TRIES = 3
const EPS = 1e-6
const KEEP_OPEN =
  'Stop loss / target are sent after the entry fills, by this app: keep it open, closing it leaves the position unprotected'

let links: Link[] = []
let loading: Promise<void> | undefined
let busy = false
const queued = new Set<Link>()
const drain = (): void => {
  const next = [...queued].filter((l) => links.includes(l))
  queued.clear()
  if (next.length) void settle(next)
}
// the exit level a tick reached before the broker was read: a price that bounces back must not cancel the exit
const hits = new Map<string, { lv: 'sl' | 'tp'; px: number }>()
const retryTimers = new Map<string, ReturnType<typeof setTimeout>>()
// open price streams, one per link
const feeds = new Map<string, () => void>()
const readAt = new Map<string, number>(),
  lastPx = new Map<string, number>()

let rev = 0
const subs = new Set<() => void>()
const save = (): void => {
  rev++
  for (const f of subs) f()
  void saveKv(KEY, links)
}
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
          heldToast(
            l.sym,
            'Exits not confirmed',
            'The stop loss / target watch was being armed when the app closed: check your position'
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
  return l.phase === 'armed' && hitLevel(l, p) !== undefined
}

// which exit level the price has reached: the stop loss when it moves against the position, the target when it moves with it
function hitLevel(l: Link, p: number): 'sl' | 'tp' | undefined {
  const long = l.side === 'BUY'
  const hit = (level: number | undefined, against: boolean): boolean =>
    level !== undefined && (against === long ? p <= level : p >= level)
  return hit(l.sl, true) ? 'sl' : hit(l.tp, false) ? 'tp' : undefined
}

function onTick(l: Link, p: number): void {
  if (!(p > 0)) return
  lastPx.set(l.id, p)
  if (l.phase === 'armed' && !hits.has(l.id)) {
    const lv = hitLevel(l, p)
    if (lv !== undefined) hits.set(l.id, { lv, px: p })
  }
  if (!reached(l, p) && !hits.has(l.id)) return
  const wait = RETRY_MS - (Date.now() - (readAt.get(l.id) ?? 0))
  if (wait > 0) {
    // too soon to read again: read once the wait is over, even when the price has moved away by then
    if (!retryTimers.has(l.id))
      retryTimers.set(
        l.id,
        setTimeout(() => {
          retryTimers.delete(l.id)
          readAt.set(l.id, Date.now())
          void settle([l])
        }, wait)
      )
    return
  }
  readAt.set(l.id, Date.now())
  void settle([l])
}

const down = new Set<string>()
const misses = new Map<string, number>()
function feedState(l: Link, up: boolean): void {
  if (!feeds.has(l.id)) return
  if (!up) {
    if (down.has(l.id)) return
    down.add(l.id)
    heldToast(
      l.sym,
      'Price feed lost',
      'Stop loss / target are not watched until the price feed is back: check your position'
    )
  } else if (down.delete(l.id))
    heldToast(l.sym, 'Price feed back', 'Stop loss / target are watched again', { quiet: true })
}
function unreadable(l: Link): boolean {
  const n = (misses.get(l.id) ?? 0) + 1
  misses.set(l.id, n)
  if (n === 3 && l.phase === 'armed')
    heldToast(
      l.sym,
      'Cannot read position',
      'The broker position could not be read 3 times: stop loss / target may not close, check your position'
    )
  return true
}
function retryClose(l: Link, why: string): boolean {
  l.fails = (l.fails ?? 0) + 1
  if (l.fails >= MAX_CLOSE_TRIES) return false
  rejectToast(
    l.sym,
    why + '. Retrying the close',
    undefined,
    'Close failed (' + l.fails + '/' + MAX_CLOSE_TRIES + ')'
  )
  if (!retryTimers.has(l.id))
    retryTimers.set(
      l.id,
      setTimeout(() => {
        retryTimers.delete(l.id)
        readAt.set(l.id, Date.now())
        void settle([l])
      }, RETRY_MS)
    )
  return true
}
function watch(l: Link): void {
  if (feeds.has(l.id)) return
  const s = market.stream(l.sym, 60)
  if (!s) {
    heldToast(
      l.sym,
      'Exits not watched',
      'No live price for this symbol: stop loss / target cannot be watched'
    )
    return
  }
  feeds.set(
    l.id,
    s.open(
      (u) => onTick(l, 'bar' in u ? u.bar.close : u.price),
      (up) => feedState(l, up)
    )
  )
}

function unwatch(id: string): void {
  const stop = feeds.get(id)
  feeds.delete(id)
  stop?.()
  feeds.delete(id)
  readAt.delete(id)
  down.delete(id)
  misses.delete(id)
  lastPx.delete(id)
  hits.delete(id)
  clearTimeout(retryTimers.get(id))
  retryTimers.delete(id)
}

let sweeper: ReturnType<typeof setInterval> | undefined
function start(): void {
  sweeper ??= setInterval(() => {
    const old = links.filter((l) => Date.now() - l.made > LIFE_MS)
    if (old.length) void settle(old)
  }, 600000)
  for (const l of links) watch(l)
}

/** Stops every watch (tests, and when no link is left). */
export function haltExitLinks(): void {
  clearInterval(sweeper)
  sweeper = undefined
  for (const id of [...feeds.keys()]) unwatch(id)
}

function arm(l: Link): void {
  l.phase = 'armed'
  save()
}

// true = keep watching
async function step(l: Link): Promise<boolean> {
  if (Date.now() - l.made > LIFE_MS) {
    heldToast(l.sym, 'Exits ended', 'Stop loss / target watch ended (session over)')
    return false
  }
  const m = getBrokerModule(l.broker)?.emulated
  if (!m) return false
  const net = await m.netQty(probe(l))
  if (net === null) return unreadable(l)
  const got = held(l, net)
  misses.delete(l.id)
  if (l.phase === 'entry') {
    if (got + EPS < l.qty) return true
    if (l.sl === undefined && l.tp === undefined) return false
    save()
    arm(l)
    heldToast(
      l.sym,
      'Exits armed',
      'Entry filled: this app watches the stop loss and target. Closing the app leaves the position unprotected',
      {
        side: l.side,
        quiet: true
      }
    )
    l.zero = 0
    return true
  }
  // the level a tick reached, even when the price has bounced back while the broker was read
  const last = lastPx.get(l.id)
  const live = last === undefined ? undefined : hitLevel(l, last)
  const latched = hits.get(l.id)
  const lv = live ?? latched?.lv
  const at = live !== undefined ? last : latched?.px
  if (got > EPS && lv !== undefined) {
    const opp: Ticket['side'] = l.side === 'BUY' ? 'SELL' : 'BUY'
    const name = lv === 'sl' ? 'Stop loss' : 'Target'
    try {
      await m.send(
        { sym: l.sym, side: opp, type: 'MARKET', qty: got, product: l.product },
        at as number
      )
      heldToast(l.sym, name + ' hit', 'App-held level reached: position closed at market', {
        side: opp
      })
    } catch (e) {
      if (retryClose(l, (e as Error).message)) return true
      rejectToast(
        l.sym,
        (e as Error).message + '. Close the position yourself.',
        undefined,
        name + ' reached, close NOT sent'
      )
    }
    return false
  }
  if (got > EPS) {
    l.zero = 0
    return true
  }
  // an empty position book can be a one-off blank reply: two reads in a row before the watch ends
  l.zero = (l.zero ?? 0) + 1
  if (l.zero < 2) return true
  heldToast(l.sym, 'Exit watch ended', 'Position closed: stop loss and target no longer watched', {
    quiet: true
  })
  return false
}

async function settle(list: Link[]): Promise<void> {
  if (busy) return void list.forEach((l) => queued.add(l))
  busy = true
  try {
    const gone = new Set<string>()
    for (const l of list) {
      try {
        if (!(await step(l))) gone.add(l.id)
      } catch {
        unreadable(l)
      }
    }
    if (gone.size) {
      for (const id of gone) unwatch(id)
      links = links.filter((l) => !gone.has(l.id))
      save()
    }
  } finally {
    busy = false
    drain()
  }
}

/** Reads every link now, whatever the price is (tests). The app itself only reads when the price reaches a level. */
export async function tickExitLinks(): Promise<void> {
  await settle([...links])
}

/** The stop loss or target of an armed link was edited: the link follows the new price. */
export function moveExit(m: BrokerModule, sym: string, k: 'sl' | 'tp', price: number): void {
  let hit = false
  for (const l of links) {
    if (l.broker !== m.id || l.sym !== sym || l.phase !== 'armed') continue
    l[k] = price
    hits.delete(l.id)
    hit = true
  }
  if (hit) save()
}

/** Changes whenever a link is made, edited or ended, so the chart redraws its lines (useSyncExternalStore). */
export const linkRev = (): number => rev
export function subscribeLinks(f: () => void): () => void {
  subs.add(f)
  return () => void subs.delete(f)
}

/** The stop loss and target this app holds for a waiting entry order (none when there is no link). */
export function orderExits(
  broker: string,
  orderId: string
): { sl?: number; tp?: number } | undefined {
  const l = links.find((x) => x.broker === broker && x.order === orderId && x.phase === 'entry')
  return l && { sl: l.sl, tp: l.tp }
}

/** The stop loss and target this app holds for the armed position of a symbol (none when there is no link). */
export function linkExits(broker: string, sym: string): { sl?: number; tp?: number } | undefined {
  const l = links.find((x) => x.broker === broker && x.sym === sym && x.phase === 'armed')
  return l && { sl: l.sl, tp: l.tp }
}

/** A position's stop loss / target was edited (a level left out is removed): the link keeps the new levels. */
export function setLinkExits(broker: string, sym: string, c: { sl?: number; tp?: number }): void {
  let hit = false
  for (const l of links) {
    if (l.broker !== broker || l.sym !== sym || l.phase !== 'armed') continue
    l.sl = c.sl
    l.tp = c.tp
    hits.delete(l.id)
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
  heldToast(t.sym, 'Exits pending', KEEP_OPEN)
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
  const id = await em.send({ ...t, sl: undefined, tp: undefined }, ltp)
  track(m, t, base, t.type === 'MARKET' ? undefined : id || undefined)
}
