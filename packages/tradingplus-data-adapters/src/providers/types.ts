import type { Bar } from '../types'

export interface ProviderSymbol {
  id: string
  label: string
  // full instrument name and exchange, when the provider knows them (search results)
  name?: string
  exchange?: string
  // instrument class from the provider (e.g. EQUITY, ETF, FUTURE, CURRENCY, CRYPTOCURRENCY, INDEX)
  type?: string
}

export interface Quote {
  price: number
  changePct: number
}

export interface FetchRange {
  symbol: string
  // epoch seconds, inclusive
  from: number
  to: number
  // bar size in seconds; must be one the provider serves natively (see nativeInterval), default 60
  interval?: number
  onProgress?: (bars: number) => void
  signal?: AbortSignal
  // a failed request keeps what is already held: fetch newest first, so the result is an unbroken run up to the newest
  // bar. Without it (gap filling after a stored bar) any failure throws.
  partial?: boolean
  // nothing exists before what this call returns: 'limit' = the source serves no further back, 'start' = first candle
  onEnd?: (reason: 'limit' | 'start') => void
}

// a whole candle, or only a last price (time in epoch seconds) that the chart folds into its forming candle
export type LiveUpdate = { bar: Bar; closed: boolean } | { price: number; time: number }

export interface LiveStream {
  // 'ticks' = prices only: intraday steps only, and the chart re-fetches candles every minute
  kind: 'bars' | 'ticks'
  // sockets that background watching may open, when the provider limits connections
  maxSockets?: number
  // onState(true) on every (re)connect; returns the close function
  open(
    symbol: string,
    step: number,
    onUpdate: (u: LiveUpdate) => void,
    onState: (up: boolean) => void
  ): () => void
}

// A data source callable through apiFetch. One that needs a login returns nothing (quotes, search) until connected.
export interface DataProvider {
  id: string
  name: string
  symbols: ProviderSymbol[]
  // bars of range.interval (default 60s), sorted ascending, deduplicated
  fetchBars(range: FetchRange): Promise<Bar[]>
  // largest natively served interval (seconds) that is <= sec and divides it evenly; the caller aggregates the rest
  nativeInterval?(sec: number): number
  // optional last price and 24h change for the watchlist, keyed by symbol id
  quotes?(symbols: string[], signal?: AbortSignal): Promise<Record<string, Quote>>
  // absent = the chart polls
  live?: LiveStream
  // readable name of a symbol id, when it can be derived without a request
  labelOf?(symbol: string): string
  // the symbol id without parts that only speed up lookups, so two spellings of one instrument compare equal
  keyOf?(symbol: string): string
  // bump when cached bars written by an older version are wrong: the app drops this provider's caches once
  cacheEpoch?: number
  // free-text symbol lookup; a provider with search accepts any symbol id it returns, not only the listed ones
  search?(query: string, signal?: AbortSignal): Promise<ProviderSymbol[]>
  // instrument class, exchange and whether its market is open right now (null = unknown); label = display name when
  // the symbol id is not readable
  info?(
    symbol: string,
    signal?: AbortSignal
  ): Promise<{
    type?: string
    exchange?: string
    open: boolean | null
    label?: string
    // smallest price step, only when the provider reports it (default 0.01)
    tickSize?: number
    // order limits, only when the provider reports them: quantity goes in multiples of lotSize up to freezeQty, the price
    // stays inside minPrice..maxPrice (circuit limits)
    lotSize?: number
    freezeQty?: number
    minPrice?: number
    maxPrice?: number
    // margin = trade value / leverage, per symbol, only when the provider reports it
    leverage?: number
  }>
}
