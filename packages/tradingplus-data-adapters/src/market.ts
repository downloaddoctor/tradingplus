import { listProviders } from './providers'
import type { DataProvider, LiveUpdate, ProviderSymbol, Quote } from './providers/types'
import { hasCredential } from './api'
import { BoundedMap } from './boundedMap'
import { DEFAULT_TICK_SIZE, instrumentId, instrumentLabel, parseInstrument } from './instrument'
import type { Instrument } from './instrument'
import type { Bar } from './types'

// The app's one door to market data: everything is addressed by instrument id, no caller needs a provider.

export interface SearchHit extends ProviderSymbol {
  providerId: string
  providerName: string
}

async function search(query: string, signal?: AbortSignal) {
  const failed: string[] = []
  // connected (logged in) providers list their results first
  const sources = listProviders()
    .filter((p) => p.search)
    .sort((a, b) => Number(hasCredential(b.id)) - Number(hasCredential(a.id)))
  const lists = await Promise.all(
    sources.map(async (p): Promise<SearchHit[]> => {
      try {
        const res = await p.search!(query, signal)
        return res.map((s) => ({ ...s, providerId: p.id, providerName: p.name }))
      } catch {
        failed.push(p.id)
        return []
      }
    })
  )
  return { hits: lists.flat(), failed }
}

// Several hooks poll the same symbols on their own timers: identical requests share one fetch and its result for QUOTE_TTL ms.
// The shared fetch ignores any single caller's signal (one unmount must not abort the others); callers check their own.
const QUOTE_TTL = 1500
const quoteCache = new BoundedMap<string, Promise<Record<string, Quote>>>(32, QUOTE_TTL)

function sharedQuotes(p: DataProvider, symbols: string[]): Promise<Record<string, Quote>> {
  const key = p.id + '|' + [...symbols].sort().join(',')
  const hit = quoteCache.get(key)
  if (hit) return hit
  const res = p.quotes!(symbols)
  quoteCache.set(key, res)
  res.catch(() => {
    if (quoteCache.get(key) === res) quoteCache.delete(key)
  })
  return res
}

// Last price per instrument id, fed by a 1m live stream that opens on the first request for that id and stays open.
// quotes() overlays it on the REST result, so a price poll is fresh without extra calls once the stream is up.
const livePrice = new BoundedMap<string, { price: number; at: number }>(512)
// at most 64 streams stay open: the least recently quoted id is closed when a new one opens
const liveOpen = new BoundedMap<string, () => void>(64, Infinity, (id, stop) => {
  stop()
  // a closed stream can no longer report it is down, so its last price must not stay valid
  livePrice.delete(id)
})
// a stream price stays valid until the stream reports it is down (watchLive deletes it), so no REST call while it exists
const CHANGE_TTL = 300000
const restSeen = new BoundedMap<string, { q: Quote; at: number }>(512)

// Market open state per id (provider.info). While a market is closed its last quote stays valid, so quotes() serves the
// stored one and skips the request; the state is re-checked every OPEN_TTL, so polling resumes when the market opens.
const OPEN_TTL = 5 * 60000
const openState = new BoundedMap<string, { open: boolean | null; at: number; busy: boolean }>(512)

function checkOpen(id: string): void {
  const s = openState.get(id)
  if (s && (s.busy || Date.now() - s.at < OPEN_TTL)) return
  const entry = { open: s?.open ?? null, at: s?.at ?? 0, busy: true }
  openState.set(id, entry)
  info(id)
    .then((i) => openState.set(id, { open: i?.open ?? null, at: Date.now(), busy: false }))
    .catch(() => openState.set(id, { open: entry.open, at: Date.now(), busy: false }))
}

function watchLive(id: string): void {
  if (liveOpen.get(id)) return
  const s = stream(id, 60)
  if (!s || s.kind !== 'bars') return
  liveOpen.set(
    id,
    s.open(
      (u) => {
        const price = 'bar' in u ? u.bar.close : u.price
        livePrice.set(id, { price, at: Date.now() })
      },
      (up) => {
        if (!up) livePrice.delete(id)
      }
    )
  )
}

/** Quotes keyed by instrument id; a failing provider is left out. */
async function quotes(ids: string[], signal?: AbortSignal): Promise<Record<string, Quote>> {
  const now = Date.now()
  // REST only for ids the stream cannot serve yet, and a slow refresh of the 24h change (a kline has no change)
  const need = ids.filter((id) => {
    watchLive(id)
    const l = livePrice.get(id)
    const r = restSeen.get(id)
    if (r) checkOpen(id)
    // closed market with a stored quote: nothing new can arrive
    if (r && openState.get(id)?.open === false) return false
    return !l || !r || now - r.at > CHANGE_TTL
  })
  if (need.length > 0) {
    const rest = await restQuotes(need, signal)
    for (const [id, q] of Object.entries(rest)) restSeen.set(id, { q, at: Date.now() })
  }
  const out: Record<string, Quote> = {}
  for (const id of ids) {
    const l = livePrice.get(id)
    const r = restSeen.get(id)?.q
    if (l) out[id] = { changePct: r?.changePct ?? 0, price: l.price }
    else if (r) out[id] = r
  }
  return out
}

async function restQuotes(ids: string[], signal?: AbortSignal): Promise<Record<string, Quote>> {
  const out: Record<string, Quote> = {}
  await Promise.all(
    listProviders().map(async (p) => {
      const symbols = ids.flatMap((id) => {
        const x = parseInstrument(id)
        return x?.provider === p ? [x.symbol] : []
      })
      if (!p.quotes || symbols.length === 0) return
      try {
        if (signal?.aborted) return
        const q = await sharedQuotes(p, symbols)
        if (signal?.aborted) return
        for (const [symbol, v] of Object.entries(q)) out[instrumentId(p.id, symbol)] = v
      } catch {
        // offline or rate limited
      }
    })
  )
  return out
}

function nativeStep(id: string, tf: number): number {
  return Math.max(60, parseInstrument(id)?.provider.nativeInterval?.(tf) ?? 60)
}

/** Providers with their symbols as instrument ids (import dialog, watchlist defaults). */
function providers() {
  return listProviders().map((p) => ({
    id: p.id,
    name: p.name,
    symbols: p.symbols.map((s) => ({
      id: instrumentId(p.id, s.id),
      symbol: s.id,
      label: s.label
    }))
  }))
}

/** Every listed instrument id; the first one opens on a first start. */
const defaults = (): string[] =>
  listProviders().flatMap((p) => p.symbols.map((s) => instrumentId(p.id, s.id)))

const providerName = (id: string): string | undefined => parseInstrument(id)?.provider.name

/** Whether an id can be opened: its provider lists it or accepts any symbol it can search. */
function known(id: string): boolean {
  const x = parseInstrument(id)
  return !!x && !!(x.provider.search || x.provider.symbols.some((s) => s.id === x.symbol))
}

/** Providers that version their cached bars (a higher epoch makes the app drop their old caches once). */
const cacheEpochs = () =>
  listProviders().flatMap((p) => (p.cacheEpoch ? [{ providerId: p.id, epoch: p.cacheEpoch }] : []))

/** Bars of one range at a native step (default 1m). */
async function fetchRange(id: string, from: number, to: number, step?: number): Promise<Bar[]> {
  const x = parseInstrument(id)
  if (!x) return []
  return x.provider.fetchBars({ symbol: x.symbol, from, to, interval: step })
}

// A window ending now can fall entirely in a market closure (nights, weekends, holidays: some providers answer 200 with
// no rows), so an under-filled window is retried with a doubled span (up to 6 times) and trimmed to the newest `count`.
/** The latest `count` bars of a native step. */
// longer than weekends and holiday breaks, in seconds
const CLOSURE = 10 * 86400
// Closed market: a window fetched after the close is final, so later calls (alerts refresh, stale-cache refill) get it from memory until info() sees the market open.
// each entry holds up to `count` bars, so only the 24 most recently used windows are kept
const latestCache = new BoundedMap<string, { bars: Bar[]; count: number }>(24)

async function latest(id: string, step: number, count: number): Promise<Bar[]> {
  // the open state is known before the first window is fetched, so a closed market is cached from the first answer
  await info(id).catch(() => null)
  const key = id + '|' + step
  const c = latestCache.get(key)
  if (c && c.count >= count && isClosed(id)) return c.bars.slice(-count)
  const got = await fetchLatest(id, step, count)
  if (isClosed(id)) latestCache.set(key, { bars: got, count })
  else latestCache.delete(key)
  return got
}

async function fetchLatest(id: string, step: number, count: number): Promise<Bar[]> {
  const x = parseInstrument(id)
  if (!x) return []
  const to = Math.floor(Date.now() / 1000)
  // markets with sessions (tick feeds) hold far fewer bars than the wall-clock span
  let span = step * count * (x.provider.live?.kind === 'ticks' ? 5 : 1)
  let bars: Bar[] = []
  let ended = false
  for (let n = 0; n < 6; n++) {
    let got: Bar[]
    try {
      got = await x.provider.fetchBars({
        symbol: x.symbol,
        from: to - span,
        to,
        interval: step,
        partial: true,
        onEnd: () => {
          ended = true
        }
      })
    } catch (e) {
      // a failed wider request never discards the bars already held
      if (bars.length === 0) throw e
      break
    }
    const grew = got.length > bars.length
    if (grew) bars = got
    // a reported end means there is no more to get; so does a widening longer than any market closure that adds
    // nothing (young listing)
    if (bars.length >= count || ended || (!grew && bars.length > 0 && span / 2 >= CLOSURE)) break
    span *= 2
  }
  return bars.slice(-count)
}

/** Bars from `last` (re-fetched: it may have been still forming) up to now. */
// Closed market: the first fetch after the close brings the final bars, later ones answer empty (the caller keeps its cache)
// until info() sees the market open again.
const settled = new Set<string>()
const isClosed = (id: string): boolean => openState.get(id)?.open === false

async function newer(id: string, step: number, last: number): Promise<Bar[]> {
  checkOpen(id)
  const key = id + '|' + step
  if (isClosed(id) && settled.has(key)) return []
  const got = await fetchRange(id, last, Math.floor(Date.now() / 1000), step)
  if (isClosed(id)) settled.add(key)
  return got
}

// An empty chunk can be a closure, not the end of history: an empty window is retried with a doubled span (up to 5
// times, ~31x) before the caller treats it as 'no older bars'.
/**
 * One chunk of up to `count` bars strictly before `first` (epoch seconds of the oldest stored bar). `end` is set when
 * the provider reported that nothing exists before the returned bars.
 */
async function older(
  id: string,
  step: number,
  first: number,
  count: number
): Promise<{ bars: Bar[]; end?: 'limit' | 'start' }> {
  const x = parseInstrument(id)
  if (!x) return { bars: [] }
  let span = count * step
  let best: Bar[] = []
  let end: 'limit' | 'start' | undefined
  for (let n = 0; n < 5 && !end; n++) {
    let bars: Bar[]
    try {
      bars = await x.provider.fetchBars({
        symbol: x.symbol,
        from: first - span,
        to: first - step,
        interval: step,
        partial: true,
        onEnd: (reason) => {
          end = reason
        }
      })
    } catch (e) {
      if (best.length === 0) throw e
      break
    }
    if (bars.length > best.length) best = bars
    if (best.length >= count) break
    span *= 2
  }
  // stock sessions hold far fewer bars than the wall-clock span: keep the newest `count`
  // trimmed bars still lie before the chunk, so that is not the end yet
  if (best.length > count) return { bars: best.slice(best.length - count) }
  return { bars: best, end }
}

/** The live stream able to serve this id and step, or null. */
function stream(id: string, step: number) {
  const x = parseInstrument(id)
  const live = x?.provider.live
  if (!x || !live || (live.kind === 'ticks' && step >= 86400)) return null
  return {
    providerId: x.provider.id,
    kind: live.kind,
    maxSockets: live.maxSockets ?? Infinity,
    open: (onUpdate: (u: LiveUpdate) => void, onState: (up: boolean) => void) =>
      live.open(x.symbol, step, onUpdate, onState)
  }
}

/** The instrument behind an id; provider details are filled in when the provider can tell. */
const tickSizes = new BoundedMap<string, number>(1024)
// leverage last reported by the instrument's provider (margin = trade value / leverage); absent when it reports none
const leverages = new BoundedMap<string, number>(1024)

/** Tick size last reported by the instrument's provider (default when it reports none or was not asked yet). */
const tickSize = (id: string): number => tickSizes.get(id) ?? DEFAULT_TICK_SIZE

/** The provider's info for an id (null when it has none); remembers a reported tick size. */
const infoCache = new BoundedMap<
  string,
  { i: Awaited<ReturnType<NonNullable<DataProvider['info']>>> | null; at: number }
>(512)
async function info(id: string, signal?: AbortSignal) {
  const c = infoCache.get(id)
  // every caller (legend minute timer, alerts, gates) shares one answer; a closed market is asked only every OPEN_TTL
  if (c && Date.now() - c.at < (isClosed(id) ? OPEN_TTL : 30000)) return c.i
  const x = parseInstrument(id)
  const i = x?.provider.info ? await x.provider.info(x.symbol, signal) : null
  if (i?.tickSize && i.tickSize > 0) tickSizes.set(id, i.tickSize)
  if (i?.leverage && i.leverage >= 1) leverages.set(id, i.leverage)
  infoCache.set(id, { i, at: Date.now() })
  openState.set(id, { open: i?.open ?? null, at: Date.now(), busy: false })
  if (i?.open !== false) {
    for (const k of [...settled]) if (k.startsWith(id + '|')) settled.delete(k)
    for (const k of latestCache.keys()) if (k.startsWith(id + '|')) latestCache.delete(k)
  }
  return i
}

async function instrument(id: string, signal?: AbortSignal): Promise<Instrument> {
  const x = parseInstrument(id)
  const base: Instrument = {
    id,
    providerId: x?.provider.id ?? '',
    symbol: x?.symbol ?? id,
    label: instrumentLabel(id),
    tickSize: DEFAULT_TICK_SIZE
  }
  if (!x?.provider.info) return base
  try {
    const i = await x.provider.info(x.symbol, signal)
    const tick = i.tickSize && i.tickSize > 0 ? i.tickSize : base.tickSize
    tickSizes.set(id, tick)
    if (i.leverage && i.leverage >= 1) leverages.set(id, i.leverage)
    return {
      ...base,
      type: i.type,
      exchange: i.exchange,
      label: i.label ?? base.label,
      tickSize: tick
    }
  } catch {
    return base
  }
}

export const market = {
  search,
  quotes,
  nativeStep,
  latest,
  newer,
  older,
  fetch: fetchRange,
  stream,
  instrument,
  tickSize,
  leverage: (id: string): number | undefined => leverages.get(id),
  info,
  providers,
  defaults,
  providerName,
  known,
  cacheEpochs
}
