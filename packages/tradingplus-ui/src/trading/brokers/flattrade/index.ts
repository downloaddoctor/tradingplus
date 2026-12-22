import type { BrokerModule } from '../registry'
import { flattradeFills, useFlattradeData } from './data'
import { flattradeEmulated, flattradeTarget, placeFlattrade } from './orders'

export const flattrade: BrokerModule = {
  id: 'flattrade',
  indian: true,
  mark: { bg: '#1D4ED8', fg: '#FFFFFF', text: 'F' },
  key: (sym) => flattradeTarget(sym)?.tsym ?? null,
  contract: (sym) => ({
    derivative: /^flattrade:(NFO|BFO):/.test(sym),
    charges: !/^flattrade:(MCX|CDS):/.test(sym)
  }),
  // the API has no per-order margin call: the exchange checks it
  margin: () => Promise.resolve(null),
  place: placeFlattrade,
  emulated: flattradeEmulated,
  useData: useFlattradeData,
  fills: flattradeFills,
  staleKeys: ['flattrade:']
}
