import { useEffect, useState } from 'react'
import { tabShown, visibleInterval } from '../data'
import { create } from 'zustand'
import { market } from '@tradingplus/data-adapters'
import { getBroker, listBrokers } from '@tradingplus/data-adapters'
import { getBrokerModule, isIndianSym } from './brokers/registry'
import type { BrokerMargin } from './brokers/registry'
export type { BrokerMargin, LiveRow } from './brokers/registry'
import { loadKv, saveKv } from '../data/storage'
import { ordersChanged } from './shared'
import { emptyPaper, fill, sweepBar, tick } from './paperEngine'
import { rejectToast, tradeToast } from '../alerts/toastBuilders'
import { DEFAULTS, useTradeSettings } from './tradeSettings'
import type { MarginKind, MarginProfile } from './tradeSettings'
import type { PaperState, Side } from './paperEngine'
import type { OrderRules } from './orderRules'

const KEY = 'paperTrading'
const META_KEY = 'paperAccounts'

/** One paper account of the user; every account has its own positions, orders, history and starting capital. */
export interface PaperAccountMeta {
  id: string
  name: string
  // shown like a broker account number
  number: string
  capital?: number
}
interface AccountsMeta {
  accounts: PaperAccountMeta[]
  activeId: string
}
const MAIN: PaperAccountMeta = { id: 'main', name: 'Account 1', number: '10000001' }
// the first account keeps the original storage key, so existing trades stay where they were
const stateKey = (id: string) => (id === 'main' ? KEY : KEY + ':' + id)
// state of every account; the shown one is TradingState.paper
const states: Record<string, PaperState> = {}
import { useChartPrice } from './chartPrice'
const POLL_MS = 3000
// a gap longer than this since a symbol was last priced (hidden tab, sleep, offline) is replayed from its 1m candles
const CATCHUP_S = 10
// epoch seconds each watched symbol was last priced by the paper ticker
const seenAt = new Map<string, number>()
const SEEN_KEY = 'paperSeenAt'
const saveSeen = (): void => void saveKv(SEEN_KEY, Object.fromEntries(seenAt))
let seenLoaded: Promise<void> | undefined
const loadSeen = (): Promise<void> =>
  (seenLoaded ??= loadKv<Record<string, number>>(SEEN_KEY, {})
    .then((m) => {
      for (const [k, v] of Object.entries(m ?? {}))
        if (typeof v === 'number' && !seenAt.has(k)) seenAt.set(k, v)
    })
    .catch(() => undefined))
// bumped when a paper account that is not shown changes (device sync watches it)
let rev = 0
export const paperRev = (): number => rev

/** Every paper account with its positions, orders and history, for device sync. Never contains broker tokens. */
export function exportPaper(): {
  accounts: PaperAccountMeta[]
  states: Record<string, PaperState>
} {
  const s = useTrading.getState()
  return { accounts: s.accounts, states: { ...states, [s.activeId]: s.paper } }
}

/** Device sync: merge adds accounts this device lacks, replace takes the other device's accounts. */
export function importPaper(
  d: { accounts?: PaperAccountMeta[]; states?: Record<string, PaperState> },
  merge: boolean
): void {
  const s = useTrading.getState()
  if (!s.loaded || !Array.isArray(d.accounts) || d.accounts.length === 0 || !d.states) return
  states[s.activeId] = s.paper
  const incoming = d.accounts.filter((a) => a && typeof a.id === 'string')
  let accounts: PaperAccountMeta[]
  if (merge) {
    const have = new Set(s.accounts.map((a) => a.id))
    const add = incoming.filter((a) => !have.has(a.id))
    for (const a of add) states[a.id] = d.states[a.id] ?? emptyPaper()
    accounts = [...s.accounts, ...add]
  } else {
    accounts = incoming
    for (const a of accounts) states[a.id] = d.states[a.id] ?? emptyPaper()
    for (const id of Object.keys(states)) if (!accounts.some((a) => a.id === id)) delete states[id]
  }
  const activeId = accounts.some((a) => a.id === s.activeId) ? s.activeId : accounts[0].id
  useTrading.setState({ accounts, activeId, paper: states[activeId] ?? emptyPaper() })
  void saveKv(META_KEY, { accounts, activeId })
  for (const a of accounts) void saveKv(stateKey(a.id), states[a.id])
}

export type OrderType = 'MARKET' | 'LIMIT' | 'STOP'

export interface Ticket {
  sym: string
  side: Side
  type: OrderType
  qty: number
  price?: number
  sl?: number
  tp?: number
  product: 'I' | 'D'
  // set when the ticket edits this waiting paper order instead of creating a new one
  orderId?: string
  // live edit: 'order' = a waiting order at the broker (price, qty, exits), 'position' = the open position (exits only)
  edit?: 'order' | 'position'
  // live edit: what the panel button runs instead of placing a new order
  commit?: (t: Ticket) => Promise<void>
  // live edit: the values the order had when the panel opened, so a modify can say what changed
  before?: { price?: number; qty?: number; sl?: number; tp?: number }
}

interface TradingState {
  // never persisted: every page load starts in paper mode
  mode: 'paper' | 'live'
  loaded: boolean
  paper: PaperState
  // ticket being edited; TradeLines draws and drags its levels
  draft: Ticket | null
  setMode: (mode: 'paper' | 'live') => void
  // which connected broker is the live account when several are connected
  broker: Broker
  setBroker: (broker: Broker) => void
  setDraft: (draft: Ticket | null) => void
  update: (fn: (s: PaperState) => PaperState) => void
  accounts: PaperAccountMeta[]
  activeId: string
  // opens a new paper account with its own capital and switches to it
  openAccount: (name: string, capital: number) => string
  // removes an account with its positions, orders and history; the last one cannot be removed
  removeAccount: (id: string) => void
  switchAccount: (id: string) => void
}

export const useTrading = create<TradingState>((set, get) => ({
  mode: 'paper',
  loaded: false,
  paper: emptyPaper(),
  accounts: [MAIN],
  activeId: MAIN.id,
  draft: null,
  setMode: (mode) => set({ mode }),
  broker: listBrokers()[0]?.id ?? '',
  setBroker: (broker) => set({ broker }),
  setDraft: (draft) => set({ draft }),
  switchAccount: (id) => {
    const s = get()
    const acc = s.accounts.find((a) => a.id === id)
    if (!s.loaded || !acc || id === s.activeId) return
    states[s.activeId] = s.paper
    // remember the capital of the account being left (the first one has none stored until now)
    const { capital } = useTradeSettings.getState()
    const accounts = s.accounts.map((a) => (a.id === s.activeId ? { ...a, capital } : a))
    set({ accounts, activeId: id, paper: states[id] ?? emptyPaper(), draft: null })
    void saveKv(META_KEY, { accounts, activeId: id })
    // the balance shown everywhere comes from the capital setting: point it at this account
    useTradeSettings.getState().set({ capital: acc.capital ?? DEFAULTS.capital })
  },
  openAccount: (name, capital) => {
    if (!get().loaded) return ''
    const id = Date.now().toString(36)
    const accounts = get().accounts
    const acc: PaperAccountMeta = {
      id,
      name: name.trim() || 'Account ' + (accounts.length + 1),
      number: String(10000000 + Math.floor(Math.random() * 89999999)),
      capital: capital > 0 ? capital : DEFAULTS.capital
    }
    states[id] = emptyPaper()
    set({ accounts: [...accounts, acc] })
    get().switchAccount(id)
    return id
  },
  removeAccount: (id) => {
    const s = get()
    if (s.accounts.length < 2 || !s.accounts.some((a) => a.id === id)) return
    const other = s.accounts.find((a) => a.id !== id)
    if (id === s.activeId && other) get().switchAccount(other.id)
    const accounts = get().accounts.filter((a) => a.id !== id)
    delete states[id]
    set({ accounts })
    void saveKv(META_KEY, { accounts, activeId: get().activeId })
    void saveKv(stateKey(id), undefined)
  },
  update: (fn) => {
    // before the stored account is read, a write would overwrite it
    if (!get().loaded) return
    const paper = fn(get().paper)
    if (paper === get().paper) return
    set({ paper })
    states[get().activeId] = paper
    void saveKv(stateKey(get().activeId), paper)
  }
}))

void (async () => {
  const meta = await loadKv<AccountsMeta>(META_KEY, { accounts: [MAIN], activeId: MAIN.id })
  const accounts = meta.accounts?.length ? meta.accounts : [MAIN]
  const activeId = accounts.some((a) => a.id === meta.activeId) ? meta.activeId : accounts[0].id
  await Promise.all(
    accounts.map(async (a) => {
      states[a.id] = await loadKv<PaperState>(stateKey(a.id), emptyPaper())
    })
  )
  useTrading.setState({ accounts, activeId, paper: states[activeId], loaded: true })
})()

// deposit / withdraw and the settings dialog change the capital: keep it on the shown account
useTradeSettings.subscribe((s, prev) => {
  if (s.capital === prev.capital) return
  const { accounts, activeId, loaded } = useTrading.getState()
  if (!loaded) return
  const next = accounts.map((a) => (a.id === activeId ? { ...a, capital: s.capital } : a))
  useTrading.setState({ accounts: next })
  void saveKv(META_KEY, { accounts: next, activeId })
})

const typeName = (t: OrderType) => (t === 'MARKET' ? 'Market' : t === 'LIMIT' ? 'Limit' : 'Stop')

// toasts for what one price update did: resting orders filled, positions closed by stop loss / target
function reportFills(before: PaperState, after: PaperState): void {
  for (const o of before.orders) {
    if (after.orders.some((x) => x.id === o.id)) continue
    tradeToast({
      kind: 'executed',
      title: typeName(o.type) + ' order executed on',
      symbol: o.sym,
      side: o.side,
      detail: o.qty + ' at ' + o.price
    })
  }
  for (const [sym, p] of Object.entries(before.positions)) {
    if (after.positions[sym]) continue
    tradeToast({
      kind: 'executed',
      title: 'Position closed on',
      symbol: sym,
      side: p.qty > 0 ? 'SELL' : 'BUY',
      detail: String(Math.abs(p.qty))
    })
  }
}

// crypto.randomUUID only exists in secure contexts: on a phone opened by LAN http it is undefined and threw here
const newId = (): string =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2)

// The demo account has its own margin and charges per kind of instrument, set by the user (tradeSettings.profiles), like each real broker has its own.
// warmKinds learns the instrument type of a symbol (async); the demo account then reads it synchronously.
const kinds = new Map<string, string | undefined>()
/** Which demo margin profile applies: the kind of the instrument, and for stocks the product. */
export function kindOf(sym: string, product: string): MarginKind {
  const t = (kinds.get(sym) ?? '').toUpperCase()
  if (t.includes('CRYPTO')) return 'crypto'
  if (t === 'CURRENCY' || t === 'FOREX') return 'forex'
  if (t === 'FUTURE') return 'future'
  if (t === 'OPTION') return 'option'
  if (t === 'EQUITY' || t === 'ETF') return product === 'I' ? 'stockI' : 'stockD'
  return 'other'
}

/** The demo margin profile (leverage and charges) of a symbol. */
export function profileOf(sym: string, product: string): MarginProfile {
  const p = useTradeSettings.getState().profiles[kindOf(sym, product)]
  return { ...p, leverage: p.leverage >= 1 ? p.leverage : 1 }
}

/** Remembers the instrument type of these symbols. */
export async function warmKinds(syms: string[]): Promise<void> {
  await Promise.all(
    [...new Set(syms)].map(async (sym) => {
      const i = await market.info(sym).catch(() => null)
      kinds.set(sym, i?.type)
    })
  )
}

/** warmKinds for an order about to be margined or placed, and for every open demo position. */
export const warmFor = (t: Ticket): Promise<void> =>
  warmKinds([t.sym, ...Object.keys(useTrading.getState().paper.positions)])

/** The margin the demo account has left: capital plus realized profit minus the margin its open positions hold, each at the leverage of its own kind. */
export function paperFunds(
  paper: ReturnType<typeof useTrading.getState>['paper'],
  capital: number
): { available: number } {
  const held = Object.entries(paper.positions).reduce(
    (a, [sym, x]) => a + (Math.abs(x.qty) * x.avg) / profileOf(sym, 'I').leverage,
    0
  )
  return { available: Math.max(0, capital + paper.realized - held) }
}

/** What the demo account answers for an order, in the shape the live brokers answer: margin = trade value / leverage and charges = percent of the value plus a flat fee, both from the user's profile of this kind of instrument. The part that closes a held position needs no margin. */
export function paperMargin(t: Ticket, ltp: number): BrokerMargin {
  const { paper } = useTrading.getState()
  const { capital } = useTradeSettings.getState()
  const funds = paperFunds(paper, capital)
  const prof = profileOf(t.sym, t.product)
  const price = t.type === 'MARKET' ? ltp : Number(t.price)
  const pos = paper.positions[t.sym]
  const signed = t.side === 'BUY' ? t.qty : -t.qty
  const closes =
    pos && Math.sign(pos.qty) !== Math.sign(signed) ? Math.min(Math.abs(pos.qty), t.qty) : 0
  const value = t.qty * price
  return {
    required: ((t.qty - closes) * price) / prof.leverage,
    available: funds.available,
    charges: Math.round(((value * prof.chargePct) / 100 + prof.chargeFlat) * 100) / 100,
    leverage: prof.leverage
  }
}

/** Why the demo account refuses this order (the broker's 'Not enough margin'), or null when it accepts it. */
export function paperReject(t: Ticket, ltp: number): string | null {
  const m = paperMargin(t, ltp)
  const r2 = (n: number) => Math.round(n * 100) / 100
  return m.required > m.available + 1e-9
    ? 'Not enough margin: needs ' + r2(m.required) + ', available ' + r2(m.available)
    : null
}

/** Places a demo order; false when the account refused it (a toast says why). */
export function placePaper(t: Ticket, ltp: number): boolean {
  if (!useTrading.getState().loaded) return false
  const why = paperReject(t, ltp)
  if (why) {
    rejectToast(t.sym, why, t.side, t.qty + ' ' + t.type.toLowerCase())
    return false
  }
  useTrading.getState().update((s) => {
    if (t.type === 'MARKET') return fill(s, t.sym, t.side, t.qty, ltp, t.sl, t.tp)
    const order = {
      id: newId(),
      sym: t.sym,
      side: t.side,
      type: t.type,
      qty: t.qty,
      price: t.price ?? 0,
      sl: t.sl,
      tp: t.tp
    }
    // a marketable limit fills on this price
    return tick({ ...s, orders: [...s.orders, order] }, t.sym, ltp)
  })
  const resting =
    t.type !== 'MARKET' &&
    ((t.price ?? 0) - ltp) * (t.side === 'BUY' ? 1 : -1) * (t.type === 'LIMIT' ? 1 : -1) < 0
  tradeToast({
    kind: resting ? 'placed' : 'executed',
    title: typeName(t.type) + (resting ? ' order placed on' : ' order executed on'),
    symbol: t.sym,
    side: t.side,
    detail: t.qty + ' at ' + (resting ? t.price : ltp)
  })
  return true
}

/** Latest price of one instrument, polled. null until the first reply for this id. */
export function usePrice(id: string | null): number | null {
  const [last, setLast] = useState<{ id: string; price: number } | null>(null)
  const chart = useChartPrice(id)
  useEffect(() => {
    if (!id) return
    const ctl = new AbortController()
    const load = async () => {
      try {
        const q = (await market.quotes([id], ctl.signal))[id]
        if (q && !ctl.signal.aborted) setLast({ id, price: q.price })
      } catch {
        // offline or not connected: drop the price so nothing trades on a stale one
        if (!ctl.signal.aborted) setLast(null)
      }
    }
    void load()
    const stop = visibleInterval(() => void load(), POLL_MS)
    return () => {
      ctl.abort()
      stop()
    }
  }, [id])
  return chart ?? (last && last.id === id ? last.price : null)
}

/** Realized P&L of an account that is not the shown one (the shown one is TradingState.paper). */
export const storedRealized = (id: string): number => states[id]?.realized ?? 0

// symbols of one account that need prices: resting orders, stop losses and targets
const watched = (paper: PaperState): string[] => [
  ...paper.orders.map((o) => o.sym),
  ...Object.entries(paper.positions)
    .filter(([, p]) => p.sl !== undefined || p.tp !== undefined)
    .map(([sym]) => sym)
]

/** Feeds prices to every paper account, shown or not, so its orders, stop losses and targets still trigger. */
export function usePaperTicker(): void {
  const paper = useTrading((s) => s.paper)
  const accounts = useTrading((s) => s.accounts)
  const activeId = useTrading((s) => s.activeId)
  const key = [
    ...new Set(
      accounts.flatMap((a) => watched(a.id === activeId ? paper : (states[a.id] ?? emptyPaper())))
    )
  ]
    .sort()
    .join(',')
  useEffect(() => {
    if (!key) return
    const ids = key.split(',')
    const ctl = new AbortController()
    const load = async () => {
      try {
        await loadSeen()
        const q = await market.quotes(ids, ctl.signal)
        const nowS = Math.floor(Date.now() / 1000)
        // candles the app did not see (hidden tab, sleep): replay their high and low so a touch between two prices still fills
        const missed: Record<string, { time: number; low: number; high: number }[]> = {}
        for (const id of ids) {
          const since = Math.max(seenAt.get(id) ?? nowS, nowS - 86400)
          if (nowS - since > CATCHUP_S) {
            try {
              missed[id] = (await market.newer(id, 60, since)).filter((b) => b.time >= since)
            } catch {
              // seenAt stays: the next poll tries the same span again
              continue
            }
          }
          seenAt.set(id, nowS)
        }
        saveSeen()
        if (ctl.signal.aborted) return
        const now = useTrading.getState()
        for (const { id: accId } of now.accounts) {
          const shown = accId === now.activeId
          const before = shown ? now.paper : states[accId]
          if (!before) continue
          const after = ids.reduce((st, id) => {
            let n = st
            for (const b of missed[id] ?? []) n = sweepBar(n, id, b.low, b.high)
            return q[id] ? tick(n, id, q[id].price) : n
          }, before)
          if (after === before) continue
          if (shown) now.update(() => after)
          else {
            states[accId] = after
            rev++
            void saveKv(stateKey(accId), after)
          }
          reportFills(before, after)
        }
      } catch {
        // retried on the next poll
      }
    }
    // one poll at a time: the background timer, the visible timer and visibilitychange can fire together
    let flying = false
    const guarded = async () => {
      if (flying) return
      flying = true
      try {
        await load()
      } finally {
        flying = false
      }
    }
    // a hidden tab skips the visible poll and throttles timers: poll slowly in the background and at once on return
    const onShow = () => {
      if (tabShown()) void guarded()
    }
    document.addEventListener('visibilitychange', onShow)
    const bg = window.setInterval(() => {
      if (!tabShown()) void guarded()
    }, 15000)
    void guarded()
    const stop = visibleInterval(() => void guarded(), POLL_MS)
    return () => {
      ctl.abort()
      stop()
      window.clearInterval(bg)
      document.removeEventListener('visibilitychange', onShow)
      // a symbol that is no longer watched must not replay old candles against a later order
      for (const id of ids) seenAt.delete(id)
      saveSeen()
    }
  }, [key])
}

export type Broker = string
export const brokerName = (b: string | null | undefined): string => (b && getBroker(b)?.name) || ''

/** A broker that can trade: connected, and for Upstox not a data-only Analytics Token. */
export const brokerUsable = (b: Broker): boolean => getBroker(b)?.usable() ?? false

/** Any registered broker with a usable login. */
export const anyBrokerUsable = (): boolean => listBrokers().some((b) => b.usable())

/** The live broker: the picked one when it is usable, else the other usable one, else null. */
export function pickBroker(pref: Broker): Broker | null {
  if (brokerUsable(pref)) return pref
  return listBrokers().find((b) => b.usable())?.id ?? null
}

/** pickBroker with the broker picked in the account panel. */
export const liveBrokerNow = (): Broker | null => pickBroker(useTrading.getState().broker)

/** Broker of a chart symbol ('navia:' / 'upstox:'), else the one picked in the account panel. */
function brokerOfSym(sym: string): Broker | null {
  const own = getBroker(sym.slice(0, Math.max(0, sym.indexOf(':'))))
  return own ? own.id : liveBrokerNow()
}

/** False when orders of the broker behind this symbol carry no stop loss or target. */
export const exitsAllowed = (sym: string): boolean => {
  const b = getBroker(sym.slice(0, Math.max(0, sym.indexOf(':'))))
  return b ? b.exits : true
}

const ticketSym = (t: Ticket): string => t.sym

/** True when the order panel may offer a stop loss and target: the broker sends them itself, or the trading layer holds them (exitLinks.ts). */
export const exitsOffered = (sym: string): boolean =>
  exitsAllowed(sym) || !!getBrokerModule(sym.slice(0, Math.max(0, sym.indexOf(':'))))?.emulated

/** Key of the symbol for the broker that would get its order (the symbol's own broker, else the one picked in the account panel), else null. */
export function tradeKey(sym: string): string | null {
  return getBrokerModule(brokerOfSym(sym))?.key(sym) ?? null
}

/** Margin, available margin and charges of the live broker for this ticket (one shape for every broker). */
export function brokerMargin(t: Ticket, ltp: number): Promise<BrokerMargin | null> {
  const tr = getBrokerModule(brokerOfSym(ticketSym(t)))
  return tr ? tr.margin(t, ltp) : Promise.resolve(null)
}

// Indian exchanges take prices in multiples of the tick (0.05 on most stocks, 0.01 on some): a multiple of 0.05 is valid for both, so it is the floor; a provider that reports a larger tick wins
const INDIA_TICK = 0.05
function liveTick(sym: string): number {
  const reported = market.tickSize(sym)
  return isIndianSym(sym) ? Math.max(INDIA_TICK, reported) : reported
}

/** Order limits of an instrument: what its provider reports, else one unit and the default tick. */
export function useOrderRules(sym: string): OrderRules {
  const [got, setGot] = useState<{ sym: string; info: Awaited<ReturnType<typeof market.info>> }>()
  useEffect(() => {
    let off = false
    void market.info(sym).then(
      (info) => {
        if (!off) setGot({ sym, info })
      },
      // offline or not connected: the defaults stay
      () => undefined
    )
    return () => {
      off = true
    }
  }, [sym])
  const i = got?.sym === sym ? got.info : null
  return {
    tick: liveTick(sym),
    lot:
      i?.lotSize && i.lotSize > 0
        ? i.lotSize
        : /CRYPTO|CURRENCY|FOREX/i.test(i?.type ?? '')
          ? 0.01
          : 1,
    maxQty: i?.freezeQty,
    minPrice: i?.minPrice,
    maxPrice: i?.maxPrice
  }
}

/** A price on the tick grid of its instrument (nearest tick). */
export function snapPrice(sym: string, price: number): number {
  const tick = liveTick(sym)
  return Math.round(Math.round(price / tick) * tick * 1e6) / 1e6
}

/** The price a menu shows: on the tick grid for Indian symbols; others stay as read, since their tick may be unknown. */
export function menuPrice(sym: string, price: number): number {
  return isIndianSym(sym) ? snapPrice(sym, price) : price
}

/** The ticket with its entry price, stop loss and target on the tick grid, so the broker does not reject it. */
export function snapTicket(t: Ticket): Ticket {
  const s = (v: number | undefined) =>
    v === undefined || !Number.isFinite(v) ? v : snapPrice(t.sym, v)
  return { ...t, price: s(t.price), sl: s(t.sl), tp: s(t.tp) }
}

import { moveExit, placeWithExits, setOrderExits } from './exitLinks'

/** Tells the exit watcher that a stop loss / target order of this symbol was modified in place. */
export function exitModified(sym: string, k: 'sl' | 'tp', price: number): void {
  const tr = getBrokerModule(brokerOfSym(sym))
  if (tr) moveExit(tr, sym, k, price)
}

/** Sets, changes or removes the stop loss / target that follow a waiting live order (sent after its fill by exitLinks.ts). */
export async function setLiveOrderExits(orderId: string, t: Ticket): Promise<void> {
  const tr = getBrokerModule(brokerOfSym(t.sym))
  if (!tr) throw new Error('Log in to a broker to trade live')
  await setOrderExits(tr, orderId, snapTicket(t))
}

/** Sends a real order. With stop loss or target it is a GTT order (executes as LIMIT), else a regular v3 order; a broker without exits gets a plain entry, and the app holds the levels and closes at market after the fill (exitLinks.ts). */
export async function placeLive(ticket: Ticket, ltp: number): Promise<void> {
  const t = snapTicket(ticket)
  const tr = getBrokerModule(brokerOfSym(t.sym))
  if (!tr) throw new Error('Log in to a broker to trade live')
  if (tr.emulated && (t.sl !== undefined || t.tp !== undefined)) await placeWithExits(tr, t, ltp)
  else await tr.place(t, ltp)
  // the account data (and the chart arrows) are asked again now, not by a timer
  ordersChanged()
}
