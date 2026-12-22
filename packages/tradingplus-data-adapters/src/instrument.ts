import { getProvider } from './providers'
import { cleanTicker } from './exchange'

// One identity per instrument across the app: '<provider>:<symbol>'. Imported datasets keep their plain name.
export const instrumentId = (providerId: string, symbol: string) => providerId + ':' + symbol

export function parseInstrument(id: string) {
  const i = id.indexOf(':')
  const provider = i > 0 ? getProvider(id.slice(0, i)) : undefined
  return provider ? { provider, symbol: id.slice(i + 1) } : null
}

// What the app knows about one instrument; scripts, alerts and the UI read this instead of provider data.
export interface Instrument {
  id: string
  providerId: string
  symbol: string
  label: string
  type?: string
  exchange?: string
  // smallest price step (scripts see it as syminfo.mintick)
  tickSize: number
}

export const DEFAULT_TICK_SIZE = 0.01

/** Comparable form of an instrument id: equal for every id of the same instrument. */
export function instrumentKey(id: string): string {
  const x = parseInstrument(id)
  return x ? instrumentId(x.provider.id, x.provider.keyOf?.(x.symbol) ?? x.symbol) : id
}

/** Display name of an instrument id; anything else is returned as it is. */
export function instrumentLabel(id: string): string {
  const x = parseInstrument(id)
  if (!x) return id
  const listed = x.provider.symbols.find((s) => s.id === x.symbol)?.label
  return cleanTicker(listed ?? x.provider.labelOf?.(x.symbol) ?? x.symbol)
}
