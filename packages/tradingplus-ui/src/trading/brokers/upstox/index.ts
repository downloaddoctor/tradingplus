import type { BrokerModule } from '../registry'
import { upstoxFills, useUpstoxData } from './data'
import { cancelLive, liveRows, placeUpstox, upstoxKey, upstoxMargin } from './orders'

export const upstox: BrokerModule = {
  id: 'upstox',
  indian: true,
  mark: { bg: '#5B2D90', fg: '#FFFFFF', text: 'U' },
  key: upstoxKey,
  contract: (sym) => ({
    derivative: /^upstox:(NSE|BSE)_FO[|]/.test(sym),
    charges: !/^upstox:(MCX|NCD|BCD|NSE_COM)/.test(sym)
  }),
  margin: upstoxMargin,
  place: placeUpstox,
  useData: useUpstoxData,
  fills: upstoxFills,
  // 'upstox:history' stays: it only holds past days
  staleKeys: [
    'upstox:positions',
    'upstox:holdings',
    'upstox:orderBook',
    'upstox:gttOrders',
    'upstox:trades'
  ],
  rows: liveRows,
  cancelRow: cancelLive
}
