import { useEffect, useRef, useState } from 'react'
import { tabShown, visibleInterval } from '../data'
import { getBroker, getCredential } from '@tradingplus/data-adapters'
import { forget, onForget, ordersChanged, shared } from './shared'

export interface Login {
  id: string
  broker: string
  creds: Record<string, string>
}

/** Cash of every saved login, asked while the account list is open. */
export function useLoginCash(logins: Login[], open: boolean): Record<string, number> {
  const [out, setOut] = useState<Record<string, number>>({})
  const key = logins.map((l) => l.id + l.creds[l.broker]).join()
  useEffect(() => {
    if (!open) return
    let off = false
    for (const l of logins) {
      const token = l.creds[l.broker]
      void shared(
        'funds:' + l.broker + ':' + token,
        30000,
        () => getBroker(l.broker)?.funds(l.creds) ?? Promise.reject(new Error('Unknown broker'))
      ).then(
        (n) => {
          cashOf(l.broker, token).balance = n
          if (!off) setOut((o) => ({ ...o, [l.id]: n }))
        },
        // dead login or offline: the row stays without a figure
        () => undefined
      )
    }
    return () => {
      off = true
    }
  }, [open, key])
  return out
}

// THE data layer of a live broker account. A broker only says what its API serves (sets), what each tab needs and how
// the cash is read; when to ask, what to cache and when to ask again is decided here, so every broker behaves the same:
// - a tab asks only the sets it needs, once per visit (each set is cached through shared(): one request serves every reader);
// - nothing polls: prices follow the live stream, and an order placed or cancelled (shared.ts ordersChanged) reloads the shown tab;
//   the one exception: while the broker's watch() says an order is still on its way or waiting, the shown tab asks again every WATCH_MS (page visible only), so its fill or cancel shows up;
// - the cash is read once per account, again only when a position closed, and moves with the open P&L like the demo account.

type Tab = 'open' | 'pending' | 'closed'

export interface BrokerSource {
  // cache key of the broker ('navia'): its sets are cached under id + ':' + name (shared.ts ordersChanged drops them)
  id: string
  // shown in the not logged in message
  label: string
  // one API request each, already cached through shared()
  sets: Record<string, () => Promise<unknown[]>>
  // what each tab needs
  need: Record<Tab, string[]>
  // cash of the account (one request); a broker without it has no balance
  funds?: () => Promise<number>
  // true while an order of the loaded sets is still on its way to the exchange or waiting there: the sets are then asked again every WATCH_MS while the page is visible
  watch?: (data: Record<string, unknown[]>) => boolean
  // cache prefix dropped on each watch round (default: every set of the broker); a broker names the one cheap set that shows the status change, and the rest is read once when watching ends
  watchKey?: string
  // order updates pushed by the broker (its socket): subscribes fn, returns the unsubscribe; each push reloads the shown tab at once
  pushed?: (fn: () => void) => () => void
  // counts of closed positions / trades in the sets loaded this round, by name: the cash is read again when one changes
  closedCount?: (fresh: Record<string, unknown[]>) => Record<string, number>
}

export interface BrokerState {
  data: Record<string, unknown[]>
  // cash of the account as the broker reported it (add the open P&L with liveBalance)
  balance?: number
  loading: boolean
  error: string
  setView: (view: Tab) => void
  // the shown tab also needs this set from now on (executions listed inside a position card)
  addNeed: (set: string) => void
  // reads only the cash again (refresh button on the card)
  refreshBalance: () => Promise<void>
}

interface Cash {
  signals: Record<string, number>
  balance?: number
  pending?: Promise<number>
}
const cashes = new Map<string, Cash>()
// keyed by the login token, so another login never sees it and the account list and the card share one amount
function cashOf(broker: string, account: string): Cash {
  const key = broker + ':' + account
  let c = cashes.get(key)
  if (!c) cashes.set(key, (c = { signals: {} }))
  return c
}

// overlapping loads share one request
function readCash(src: BrokerSource, c: Cash): Promise<number> {
  c.pending ??= src.funds!().finally(() => {
    c.pending = undefined
  })
  return c.pending
}

async function cash(
  src: BrokerSource,
  account: string,
  signals: Record<string, number>
): Promise<number | undefined> {
  if (!src.funds) return undefined
  const c = cashOf(src.id, getCredential(src.id) ?? account)
  const grew = Object.entries(signals).some(
    ([k, n]) => c.signals[k] !== undefined && c.signals[k] !== n
  )
  if (c.balance === undefined || grew) c.balance = await readCash(src, c)
  // remembered only after a successful read, so a failed one is retried on the next round
  Object.assign(c.signals, signals)
  return c.balance
}

interface Loaded {
  account: string
  data: Record<string, unknown[]>
  // sets asked at least once
  got: string[]
  balance?: number
  error: string
}

const NO_DATA: Record<string, unknown[]> = {}
const WATCH_MS = 5000

/** Rows of one set, typed by the broker. */
export const rowsOf = <T>(data: Record<string, unknown[]>, set: string): T[] =>
  (data[set] ?? []) as T[]

/** The cash plus the open P&L at live prices: the balance moves while a position is open, with no request. */
export function liveBalance(
  balance: number | undefined,
  open: Array<{ ltp: number | null; avg: number; net: number; mult: number }>
): number | undefined {
  if (balance === undefined) return undefined
  return (
    balance + open.reduce((s, p) => s + (p.ltp === null ? 0 : (p.ltp - p.avg) * p.net * p.mult), 0)
  )
}

/** One live broker account: what the shown tab needs, loaded once per visit. `src` must be a constant. */
export function useBrokerSource(src: BrokerSource, account: string | null): BrokerState {
  const [view, setView] = useState<Tab>('open')
  const [extras, setExtras] = useState<Partial<Record<Tab, string[]>>>({})
  const [round, setRound] = useState(0)
  const [state, setState] = useState<Loaded | null>(null)
  // the sets already read in this visit of the tab: opening a card must not read them again
  const visit = useRef({ key: '', done: new Set<string>() })

  const need = [...new Set([...src.need[view], ...(extras[view] ?? [])])]
  const needKey = need.join()

  // an order was placed or cancelled anywhere in the app: the shown tab asks its APIs again
  useEffect(() => onForget(() => setRound((n) => n + 1)), [])

  // the broker pushes its order updates: the shown tab reloads on each one
  useEffect(() => (account ? src.pushed?.(ordersChanged) : undefined), [src, account])

  useEffect(() => {
    let off = false
    if (!account) {
      setState({
        account: '',
        data: {},
        got: Object.keys(src.sets),
        error: src.label + ' not logged in'
      })
      return
    }
    const key = view + ':' + round + ':' + account
    if (visit.current.key !== key) visit.current = { key, done: new Set() }
    const done = visit.current.done
    const want = need.filter((k) => !done.has(k))
    if (!want.length) return
    void (async () => {
      let error = ''
      const rows = await Promise.all(
        want.map(async (k) => {
          try {
            return await src.sets[k]()
          } catch (e) {
            error = (e as Error).message
            return null
          }
        })
      )
      const fresh: Record<string, unknown[]> = {}
      want.forEach((k, i) => {
        const r = rows[i]
        if (r) fresh[k] = r
      })
      let balance: number | undefined
      try {
        balance = await cash(src, account, error ? {} : (src.closedCount?.(fresh) ?? {}))
      } catch (e) {
        error = (e as Error).message
      }
      if (off) return
      for (const k of Object.keys(fresh)) done.add(k)
      setState((s) => {
        const base = s?.account === account ? s : null
        return {
          account,
          data: { ...base?.data, ...fresh },
          got: [...new Set([...(base?.got ?? []), ...want])],
          balance: balance ?? base?.balance,
          error
        }
      })
    })()
    return () => {
      off = true
    }
  }, [src, account, round, view, needKey])

  // an order that is not settled yet: its status changes at the exchange, so the shown tab asks again while it waits
  const watching = !!account && !!state && state.account === account && !!src.watch?.(state.data)
  const polled = useRef(false)
  useEffect(() => {
    if (!watching) {
      // the status settled: read every set once, so the trade, position and cash catch up
      if (polled.current && src.watchKey) forget(src.id + ':')
      polled.current = false
      return
    }
    return visibleInterval(() => {
      polled.current = true
      forget(src.watchKey ?? src.id + ':')
    }, WATCH_MS)
  }, [src, watching, state])

  // a hidden tab skips the visible poll: reload the lists as soon as the tab is shown again
  useEffect(() => {
    if (!account) return
    const onShow = () => {
      if (tabShown()) forget(src.watchKey ?? src.id + ':')
    }
    document.addEventListener('visibilitychange', onShow)
    return () => document.removeEventListener('visibilitychange', onShow)
  }, [src, account])

  const addNeed = (set: string) =>
    setExtras((e) => (e[view]?.includes(set) ? e : { ...e, [view]: [...(e[view] ?? []), set] }))

  const refreshBalance = async () => {
    if (!src.funds || !account) return
    const c = cashOf(src.id, getCredential(src.id) ?? account)
    try {
      c.balance = await readCash(src, c)
      const balance = c.balance
      setState((s) => (s ? { ...s, balance } : s))
    } catch {
      // the old amount stays
    }
  }

  return {
    data: state?.account === account ? state.data : NO_DATA,
    balance: state?.account === account ? state.balance : undefined,
    loading: !state || need.some((k) => !state.got.includes(k)),
    error: state?.error ?? '',
    setView,
    addNeed,
    refreshBalance
  }
}
