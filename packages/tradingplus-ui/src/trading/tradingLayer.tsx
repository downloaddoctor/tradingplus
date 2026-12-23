import { createContext, useContext, useEffect, useSyncExternalStore } from 'react'
import { onCredentialChange } from '@tradingplus/data-adapters'
import './brokers'
import { getBrokerModule, listBrokerModules } from './brokers/registry'
import type { BrokerModule } from './brokers/registry'
import { useCurrentLogin } from './brokerAccounts'
import { anyBrokerUsable, pickBroker, useTrading } from './trading'
import { useOrders } from './ordersStore'
import type { ReactNode } from 'react'
import { useImportedData } from './importedData'
import { usePaperData } from './paperData'
import { useBrokerCard, useImportedCard, usePaperCard } from './accountCards'
import type { AccountCard } from './accountCards'
import type { AccountData, OpenItem } from './accountTypes'
import type { Order } from './orders'
import { positionsOf } from './positions'
import { adjustOrders } from './splits'
import type { Split } from './splits'
import { ADAPTERS } from './accountAdapter'
import { withExits } from './liveExits'
import { linkRev, resumeExitLinks, subscribeLinks } from './exitLinks'
import type { AccountAdapter, AccountCaps, AccountKind } from './accountAdapter'

export type { AccountAdapter, AccountKind }

/** Cost of the open positions of some imported orders (what the card calls Invested). */
export function investedOf(orders: Order[], splits: Record<string, Split[]>): number {
  let sum = 0
  positionsOf(adjustOrders(orders, splits)).forEach((p) => {
    sum += Math.abs(p.net) * p.avg
  })
  return sum
}

/** The trading layer: every account (paper, live broker, imported report) is read through one AccountView. The UI never branches on the source. */
export interface AccountSummary {
  // cost of the open positions
  cost: number
  // open P&L of the positions that have a price
  floating: number
  // false until the prices of the account have arrived
  ready: boolean
}

export interface AccountView {
  kind: AccountKind
  data: AccountData
  summary: AccountSummary
  card: AccountCard
  adapter: AccountAdapter
  caps: AccountCaps
}

export const pnlOf = (p: OpenItem): number | null =>
  p.ltp === null ? null : (p.ltp - p.avg) * p.net * p.mult

function summarize(data: AccountData): AccountSummary {
  let cost = 0
  let floating = 0
  let priced = 0
  for (const p of data.open) {
    cost += Math.abs(p.net) * p.avg * p.mult
    const pnl = pnlOf(p)
    if (pnl === null) continue
    floating += pnl
    priced++
  }
  return { cost, floating, ready: !data.loading && (data.open.length === 0 || priced > 0) }
}

const Ctx = createContext<AccountView | null>(null)

/** The shown account; only valid inside AccountScope. */
export function useAccount(): AccountView {
  const v = useContext(Ctx)
  if (!v) throw new Error('useAccount needs an AccountScope')
  return v
}

function Provide({
  children,
  ...view
}: Omit<AccountView, 'caps' | 'adapter'> & { children: ReactNode }) {
  const adapter = ADAPTERS[view.kind]
  return <Ctx.Provider value={{ ...view, adapter, caps: adapter.caps }}>{children}</Ctx.Provider>
}

// one component per source: each calls only its own hooks, so the others never poll
function PaperScope({ children }: { children: ReactNode }) {
  const data = usePaperData()
  const card = usePaperCard(data)
  return (
    <Provide kind="paper" data={data} summary={summarize(data)} card={card}>
      {children}
    </Provide>
  )
}
// keyed by broker id where used, so the hooks of one broker never run in the slot of another
function BrokerScope({ broker, children }: { broker: BrokerModule; children: ReactNode }) {
  // the app-held levels change outside the broker data: redraw when a link does
  useSyncExternalStore(subscribeLinks, linkRev)
  // the saved links are read once the app is up, so a reload keeps the stop loss / target of waiting orders and positions
  useEffect(() => {
    void resumeExitLinks()
  }, [])
  const raw = withExits(broker.useData(), broker.id)
  // one tap trading: modify, cancel and close send at once, like placing
  const data = useCurrentLogin()?.oneTap ? { ...raw, confirmCancel: false } : raw
  const card = useBrokerCard(data, broker.id)
  return (
    <Provide kind="live" data={data} summary={summarize(data)} card={card}>
      {children}
    </Provide>
  )
}
// the picked broker when it is usable, else another usable one
function LiveScope({ children }: { children: ReactNode }) {
  const pref = useTrading((s) => s.broker)
  const id = useSyncExternalStore(onCredentialChange, () => pickBroker(pref))
  const broker = getBrokerModule(id) ?? listBrokerModules()[0]
  return (
    <BrokerScope key={broker.id} broker={broker}>
      {children}
    </BrokerScope>
  )
}
function ImportedScope({ children }: { children: ReactNode }) {
  const data = useImportedData()
  const summary = summarize(data)
  const card = useImportedCard(summary)
  return (
    <Provide kind="imported" data={data} summary={summary} card={card}>
      {children}
    </Provide>
  )
}

/** The kind of the shown account (see activeKind), re-read when the orders, the mode or a broker login change. */
export function useActiveKind(): AccountKind {
  const mode = useTrading((s) => s.mode)
  const imported = useOrders((s) => s.imported && s.all.length > 0)
  const connected = useSyncExternalStore(onCredentialChange, anyBrokerUsable)
  return imported ? 'imported' : mode === 'live' && connected ? 'live' : 'paper'
}

/** The adapter of the shown account; works outside AccountScope. */
export function useAdapter(): AccountAdapter {
  return ADAPTERS[useActiveKind()]
}

export function AccountScope({ kind, children }: { kind: AccountKind; children: ReactNode }) {
  if (kind === 'live') return <LiveScope>{children}</LiveScope>
  if (kind === 'imported') return <ImportedScope>{children}</ImportedScope>
  return <PaperScope>{children}</PaperScope>
}
