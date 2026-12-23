// The only way the UI reaches broker and paper-engine code: facts about a symbol and the order-level rules.
// The accounts themselves (positions, orders, place, cancel, margin) come from useAccount / the adapter in tradingLayer.tsx.
import { getBrokerModule, isIndianSym, moduleOfSym } from './brokers/registry'

export { isIndianSym }
export { levelError, restingType } from './paperEngine'

/** Contract facts of a symbol (derivative, charges) from the broker module that knows it. */
export const contractOf = (sym: string) => moduleOfSym(sym)?.contract(sym)

/** Drawn mark of a broker (background, text colour, letters), when the id is a broker. */
export const brokerMark = (id: string) => getBrokerModule(id)?.mark
