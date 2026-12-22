import type { BrokerModule } from '../registry'
import { naviaFills, useNaviaData } from './data'
import { naviaEmulated, naviaMargin, naviaTarget, placeNavia } from './orders'

export const navia: BrokerModule = {
  id: 'navia',
  indian: true,
  mark: { bg: '#0E9F8E', fg: '#FFFFFF', text: 'N' },
  key: (sym) => naviaTarget(sym)?.tsym ?? null,
  contract: () => ({ derivative: false, charges: true }),
  margin: naviaMargin,
  place: placeNavia,
  emulated: naviaEmulated,
  useData: useNaviaData,
  fills: naviaFills,
  staleKeys: ['navia:']
}
