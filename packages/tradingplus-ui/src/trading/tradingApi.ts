// The only way the UI reaches broker and paper-engine code: facts about a symbol and the order-level rules.
// The accounts themselves (positions, orders, place, cancel, margin) come from useAccount / the adapter in tradingLayer.tsx.
import { getBrokerModule, isIndianSym, moduleOfSym } from './brokers/registry'

export { isIndianSym }
export { levelError, restingType } from './paperEngine'

/** Contract facts of a symbol (derivative, charges) from the broker module that knows it. */
export const contractOf = (sym: string) => moduleOfSym(sym)?.contract(sym)

/** Drawn mark of a broker (background, text colour, letters), when the id is a broker. */
export const brokerMark = (id: string) => getBrokerModule(id)?.mark

// The rest of what the components read from the trading folder: one import path for them.
export { currentAdapter } from './accountAdapter'
export { reportAccounts } from './accountCards'
export type { FundsMove } from './accountCards'
export { closeDraft, useChartExecutions, useDraftOpen } from './accountChart'
export type { AccountData, ClosedItem, DroppedItem, OpenItem, PendingItem } from './accountTypes'
export { isCurrent, useBrokerAccounts, useCurrentLogin } from './brokerAccounts'
export { useLoginCash } from './brokerLayer'
export { useFills } from './fills'
export { estimateCharges, ruleError } from './orderRules'
export type { OrderRules, Segment } from './orderRules'
export { ORDER_TZ, parseOrdersFile, symKey } from './orders'
export type { Order, OrdersParse } from './orders'
export { groupOf, useOrders } from './ordersStore'
export type { Side } from './paperEngine'
export { openLotsOf, positionsOf, tradesOf } from './positions'
export { onForget } from './shared'
export { adjustOrders, refreshSplitsNow, useChartSplits, useSplits, useSplitsFor } from './splits'
export { DEFAULTS, DEFAULT_PROFILES, KINDS, KIND_LABEL, useTradeSettings } from './tradeSettings'
export type { MarginKind, MarginProfile } from './tradeSettings'
export {
  brokerName,
  menuPrice,
  pickBroker,
  snapPrice,
  snapTicket,
  storedRealized,
  tradeKey,
  useOrderRules,
  usePaperTicker,
  usePrice,
  useTrading
} from './trading'
export type { BrokerMargin, LiveRow, OrderType, Ticket } from './trading'
