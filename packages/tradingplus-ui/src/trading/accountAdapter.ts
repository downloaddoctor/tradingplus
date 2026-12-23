import { firePriceToast } from '../alerts/toastEvents'
import { rejectToast } from './tradeToasts'
import { useOrders } from './ordersStore'
import { getBrokerModule } from './brokers/registry'
import {
  anyBrokerUsable,
  brokerMargin,
  brokerName,
  exitsOffered,
  liveBrokerNow,
  paperMargin,
  paperReject,
  placeLive,
  placePaper,
  tradeKey,
  forBroker,
  useTrading,
  warmFor,
  warmKinds
} from './trading'
import type { PaperState } from './paperEngine'
import type { BrokerMargin, LiveRow, Ticket } from './trading'

/** The kind of an account; only the adapter registry below looks at it, the UI reads capabilities. */
export type AccountKind = 'paper' | 'live' | 'imported'

/** What an account allows; the UI reads this and never the kind. */
export interface AccountCaps {
  // orders can be placed
  trade: boolean
  // a waiting order can be dragged on the chart
  editOrders: boolean
  // real money: orders are confirmed first, sized in whole units and margined by the broker
  real: boolean
}

/** One contract for paper, live and imported accounts: what they allow and how an order is checked, margined and sent. */
export interface AccountAdapter {
  kind: AccountKind
  caps: AccountCaps
  // why the account cannot take an order on this symbol right now, or null
  blocked: (sym: string) => string | null
  // can orders on this symbol carry a stop loss or target
  exits: (sym: string) => boolean
  // why the account refuses this ticket before it is sent (like a broker's 'Not enough margin'), or null
  reject: (t: Ticket, ltp: number) => string | null
  // margin, available margin and charges for this ticket; null when it cannot be asked
  margin: (t: Ticket, ltp: number) => Promise<BrokerMargin | null>
  // sends the order; false when it was refused (already reported), rejects with the reason on a failure
  place: (t: Ticket, ltp: number) => Promise<boolean>
  // executions of this account drawn as arrows on the chart
  marksOf: (paper: PaperState) => NonNullable<PaperState['marks']>
  // name of the broker behind the account, '' when there is none
  label: () => string
  // the live broker's own orders of one symbol (key = the symbol's broker key); none for the other kinds
  rows: (key: string) => Promise<LiveRow[]>
  // cancels one of those rows
  cancelRow: (row: LiveRow) => Promise<void>
}

const NONE: NonNullable<PaperState['marks']> = []
const IMPORTED_NOTE = 'An imported report is shown: pick a demo or real account to trade'

const paper: AccountAdapter = {
  kind: 'paper',
  caps: { trade: true, editOrders: true, real: false },
  blocked: () => (useTrading.getState().loaded ? null : 'Loading paper account'),
  exits: () => true,
  reject: (t, ltp) => paperReject(forBroker(t), ltp),
  margin: async (t, ltp) => {
    await warmFor(t)
    return paperMargin(forBroker(t), ltp)
  },
  place: (t, ltp) => {
    const id = t.orderId
    if (id) {
      // it may have filled while the panel was open: placing it again would double the trade
      if (!useTrading.getState().paper.orders.some((o) => o.id === id)) {
        firePriceToast('That order is no longer waiting', t.sym)
        return Promise.resolve(true)
      }
      useTrading.getState().update((s) => ({ ...s, orders: s.orders.filter((o) => o.id !== id) }))
    }
    return warmFor(t).then(() => placePaper(forBroker(t), ltp))
  },
  marksOf: (p) => p.marks ?? NONE,
  label: () => 'Demo',
  rows: () => Promise.resolve([]),
  cancelRow: () => Promise.resolve()
}

const live: AccountAdapter = {
  kind: 'live',
  caps: { trade: true, editOrders: false, real: true },
  blocked: (sym) =>
    !tradeKey(sym)
      ? 'Your broker cannot trade this symbol: pick one from its search results'
      : !liveBrokerNow()
        ? 'Add a broker account first (New account)'
        : null,
  exits: exitsOffered,
  reject: () => null,
  margin: async (t, ltp) => {
    await warmKinds([t.sym])
    return brokerMargin(forBroker(t), ltp)
  },
  place: async (t, ltp) => {
    await warmKinds([t.sym])
    try {
      await placeLive(forBroker(t), ltp)
    } catch (e) {
      // the broker refused the order: say so in a toast too, not only in the ticket's small message line
      rejectToast(t.sym, e, t.side, t.qty + ' ' + t.type.toLowerCase())
      throw e
    }
    return true
  },
  marksOf: () => NONE,
  label: () => brokerName(liveBrokerNow()),
  rows: async (key) => (await getBrokerModule(liveBrokerNow())?.rows?.(key)) ?? [],
  cancelRow: async (r) => {
    await getBrokerModule(liveBrokerNow())?.cancelRow?.(r)
  }
}

const imported: AccountAdapter = {
  kind: 'imported',
  caps: { trade: false, editOrders: false, real: false },
  blocked: () => IMPORTED_NOTE,
  exits: () => false,
  reject: () => IMPORTED_NOTE,
  margin: () => Promise.resolve(null),
  place: () => Promise.reject(new Error(IMPORTED_NOTE)),
  marksOf: () => NONE,
  label: () => '',
  rows: () => Promise.resolve([]),
  cancelRow: () => Promise.resolve()
}

export const ADAPTERS: Record<AccountKind, AccountAdapter> = { paper, live, imported }

/** The kind of the shown account, decided in one place (imported report, else live broker when connected, else demo). */
function activeKind(): AccountKind {
  const o = useOrders.getState()
  if (o.imported && o.all.length > 0) return 'imported'
  return useTrading.getState().mode === 'live' && anyBrokerUsable() ? 'live' : 'paper'
}

/** The adapter of the shown account, for code that is not a component. */
export const currentAdapter = (): AccountAdapter => ADAPTERS[activeKind()]
