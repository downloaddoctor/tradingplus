import { binance } from './binance'
import { yahoo } from './yahoo'
import { upstox } from '../brokers/upstox'
import { navia } from '../brokers/navia'
import { flattrade } from '../brokers/flattrade'
import { registerProvider } from './registry'

export type {
  DataProvider,
  FetchRange,
  LiveStream,
  LiveUpdate,
  ProviderSymbol,
  Quote
} from './types'
export { applyUpdate } from './live'
export { getProvider, listProviders, registerProvider, unregisterProvider } from './registry'

// Add new sources here, one line each; the import dialog lists whatever is registered. Keep binance first: startup uses it.
for (const p of [binance, yahoo, upstox, navia, flattrade]) registerProvider(p)
