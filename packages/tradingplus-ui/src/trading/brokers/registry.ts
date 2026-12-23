// THE broker extension contract of the UI. One folder per broker (brokers/<id>/) exports a BrokerModule; brokers/index.ts
// registers it. Shared code (order panel, chart, account scope, fills, cache) reads this registry and never names a broker.
// The login and data side of the same id is a BrokerAdapter in data-adapters/src/brokers/<id>/.
// This file imports types only, so any module may read it without creating an import cycle.
import type { AccountData } from '../accountTypes'
import type { Order } from '../orders'
import type { Ticket } from '../trading'

/** Margin asked for a ticket, the margin available and the charges. */
export interface BrokerMargin {
  required: number
  available: number
  charges: number
  // trade value / margin required of this order: the symbol's leverage as the broker answers it
  leverage?: number
}

/** A working order or position listed under the order ticket. */
export interface LiveRow {
  id: string
  kind: 'order' | 'gtt' | 'position'
  text: string
}

/** Stop loss and target for a broker whose orders carry none (adapter exits=false): the trading layer sends a plain entry, holds the levels itself once it filled and closes at market when the price reaches one (exitLinks.ts). */
export interface EmulatedExits {
  // signed net quantity of this ticket's instrument and product (long > 0); null when it cannot be read
  netQty(t: Ticket): Promise<number | null>
  // sends one plain order, once, and returns its order id ('' when the reply has none); throws on rejection
  send(t: Ticket, ltp: number): Promise<string>
  // cancels a waiting order by the id send returned
  cancel(id: string): Promise<void>
  // the id of a waiting order after its price was modified at the broker (ids that carry the price change; absent = id stays)
  moved?(id: string, price: number): string
}

export interface BrokerModule {
  // same id as the BrokerAdapter, the data provider and the chart symbol prefix ('upstox:...')
  id: string
  // Indian exchange instruments: INR, tick floor and exchange order limits apply
  indian: boolean
  // drawn icon, used when public/icons/providers/<id>.png is missing
  mark: { bg: string; fg: string; text: string }
  // the broker's own key of a chart symbol, null when it cannot trade it
  key(sym: string): string | null
  // derivative = future or option; charges = the NSE / BSE charge rates apply
  contract(sym: string): { derivative: boolean; charges: boolean }
  // null when the broker cannot be asked
  margin(t: Ticket, ltp: number): Promise<BrokerMargin | null>
  // sends the order (its own pre-checks included); throws on rejection
  place(t: Ticket, ltp: number): Promise<void>
  // account data of the shown account: a hook, built on useBrokerSource (brokerLayer.ts)
  useData(): AccountData
  // executions drawn on the chart
  fills(): Promise<Order[]>
  // shared() cache key prefixes an order can change
  staleKeys: string[]
  // working orders and positions under the ticket, for brokers that list them there
  rows?(key: string): Promise<LiveRow[]>
  cancelRow?(row: LiveRow): Promise<void>
  // present = the order panel offers a stop loss and target although the broker has none: the app holds them and closes at market
  emulated?: EmulatedExits
}

const byId = new Map<string, BrokerModule>()

/** Adds a broker, or replaces the one with the same id. */
export function registerBrokerModule(m: BrokerModule): void {
  byId.set(m.id, m)
}

export const listBrokerModules = (): BrokerModule[] => [...byId.values()]

export const getBrokerModule = (id: string | null | undefined): BrokerModule | undefined =>
  id ? byId.get(id) : undefined

/** The broker whose id prefixes this chart symbol. */
export const moduleOfSym = (sym: string): BrokerModule | undefined =>
  getBrokerModule(sym.slice(0, Math.max(0, sym.indexOf(':'))))

/** True for symbols of a broker that trades Indian exchanges. */
export const isIndianSym = (sym: string): boolean => moduleOfSym(sym)?.indian ?? false
