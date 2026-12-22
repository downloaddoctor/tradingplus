import { finalize, toBar } from '../normalize'
import { apiFetch, registerApi, wsTarget } from '../api'
import { openSocket } from './live'
import { cleanTicker, normalizeExchange } from '../exchange'
import { protoFields } from './proto'
import type { Bar } from '../types'
import type { DataProvider, FetchRange, ProviderSymbol, Quote } from './types'

// Yahoo Finance public endpoints (stocks, ETFs, indices, FX, crypto, futures). No key. Browser access depends on
// Yahoo sending CORS headers; every request tries both hosts and a failure surfaces as an error or empty result.
// Hosts live only in registerApi below; every call is a path resolved by the API layer (api.ts) and sent through the proxy.
const DAY = 86400

// Yahoo rejects requests without a browser User-Agent and checks the Origin of its socket
registerApi({
  id: 'yahoo',
  name: 'Yahoo Finance',
  base: 'https://query1.finance.yahoo.com',
  ws: 'wss://streamer.finance.yahoo.com',
  headers: {
    'user-agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36',
    origin: 'https://finance.yahoo.com'
  }
})

// Native chart intervals (seconds -> Yahoo code). Others (2h, 4h, 3h...) are aggregated by the app from a smaller one.
const NATIVE: Array<[number, string]> = [
  [60, '1m'],
  [120, '2m'],
  [300, '5m'],
  [900, '15m'],
  [1800, '30m'],
  [3600, '60m'],
  [86400, '1d'],
  [604800, '1wk']
]

export function nativeInterval(sec: number): number {
  let best = 60
  for (const [s] of NATIVE) if (s <= sec && sec % s === 0) best = s
  return best
}

// Yahoo only serves limited history for intraday bars, and limited span per request. For 1m bars the
// server caps a single request at 8 days ('Only 8 days worth of 1m granularity data are allowed to be
// fetched per request'), so the 7-day window below stays safely inside that limit.
function limits(step: number): { maxBack: number; window: number } {
  if (step === 60) return { maxBack: 30 * DAY, window: 7 * DAY }
  if (step < 3600) return { maxBack: 59 * DAY, window: 59 * DAY }
  if (step < DAY) return { maxBack: 729 * DAY, window: 729 * DAY }
  return { maxBack: Infinity, window: 3650 * DAY }
}

interface ChartJson {
  chart?: {
    result?: Array<{
      meta?: {
        regularMarketPrice?: number
        chartPreviousClose?: number
        previousClose?: number
        regularMarketTime?: number
        instrumentType?: string
        exchangeName?: string
        fullExchangeName?: string
        currentTradingPeriod?: { regular?: { start?: number; end?: number } }
      }
      timestamp?: number[]
      indicators?: {
        quote?: Array<{
          open?: unknown[]
          high?: unknown[]
          low?: unknown[]
          close?: unknown[]
          volume?: unknown[]
        }>
      }
    }> | null
  }
}

async function getJson(
  path: string,
  signal?: AbortSignal,
  onEnd?: FetchRange['onEnd']
): Promise<unknown | null> {
  const res = await apiFetch('yahoo', path, { signal })
  // 404: symbol unknown -> no data, not an error
  if (res.status === 404) return null
  // 422: range further back than Yahoo serves
  if (res.status === 422) {
    onEnd?.('limit')
    return null
  }
  // 400 'Data doesn't exist for startDate = ...': the window is before the instrument's first candle
  if (res.status === 400 && /Data doesn't exist for startDate/.test(await res.text())) {
    onEnd?.('start')
    return null
  }
  if (!res.ok) throw new Error('Yahoo HTTP ' + res.status)
  return await res.json()
}

async function fetchBars(r: FetchRange): Promise<Bar[]> {
  const step = nativeInterval(r.interval ?? 60)
  const code = NATIVE.find(([s]) => s === step)?.[1] ?? '1m'
  const { maxBack, window } = limits(step)
  const now = Math.floor(Date.now() / 1000)
  const end = Math.min(r.to, now)
  const spans: Array<[number, number]> = []
  for (let s = Math.max(r.from, now - maxBack); s < end; s += window) {
    spans.push([s, Math.min(end, s + window)])
  }
  // partial: newest window first, so the bars held after a failure always reach the newest one
  if (r.partial) spans.reverse()
  let reported = false
  let complete = true
  const onEnd: FetchRange['onEnd'] = (reason) => {
    reported = true
    r.onEnd?.(reason)
  }
  const bars: Bar[] = []
  for (const [start, stop] of spans) {
    const path =
      '/v8/finance/chart/' +
      encodeURIComponent(r.symbol) +
      '?interval=' +
      code +
      '&period1=' +
      Math.floor(start) +
      '&period2=' +
      Math.ceil(stop) +
      '&includePrePost=false'
    let json: ChartJson | null
    try {
      json = (await getJson(path, r.signal, onEnd)) as ChartJson | null
    } catch (e) {
      if (!r.partial || bars.length === 0 || r.signal?.aborted) throw e
      complete = false
      break
    }
    const res = json?.chart?.result?.[0]
    const q = res?.indicators?.quote?.[0]
    if (res?.timestamp && q) {
      for (let i = 0; i < res.timestamp.length; i++) {
        const b = toBar(
          res.timestamp[i],
          q.open?.[i],
          q.high?.[i],
          q.low?.[i],
          q.close?.[i],
          q.volume?.[i]
        )
        if (b) bars.push(b)
      }
      r.onProgress?.(bars.length)
    }
    // nothing older exists than what was just reported
    if (r.partial && reported) break
  }
  if (complete && !reported && r.from < now - maxBack) r.onEnd?.('limit')
  bars.sort((a, b) => a.time - b.time)
  // Intraday: strip Yahoo's synthetic flat tails — the live quote tick at the fetch edge and the
  // session-close marker seen on early-close days (e.g. the flat zero-volume row at 18:00 on Black
  // Friday). Both are not candles and would otherwise appear as stray bars after the real session.
  if (step < DAY) dropSyntheticTails(bars)
  if (step === 604800) mergeSplitWeeks(bars)
  return finalize(bars, 0).bars
}

// Yahoo appends synthetic flat rows (open=high=low=close, volume 0) that are not candles:
// 1. A 'last price' row stamped with meta.regularMarketTime — e.g. 14:36:12, or the close time 21:00:00
//    when the market is shut. It carries an arbitrary second, so it also fails the 1m boundary check below.
// 2. A session-close marker after the last real bar (observed on early-close days, e.g. Black Friday):
//    whole-minute timestamp, identical OHLC, zero volume. It sits right before the weekend gap.
// Both would otherwise appear as stray flat bars (the 'dead zone' corruption). Real flat zero-volume bars
// in the middle of a session are kept — they only get dropped when a market gap (> 1h) follows.
function dropSyntheticTails(bars: Bar[]): void {
  let w = 0
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]
    const next = bars[i + 1]
    const synthetic =
      b.open === b.high &&
      b.high === b.low &&
      b.low === b.close &&
      (b.volume ?? 0) === 0 &&
      (!next || next.time - b.time > 3600)
    if (!synthetic) bars[w++] = b
  }
  bars.length = w
}

// The current week arrives as two rows (the week start plus a row stamped with the current time). Rows closer than
// one week to the previous one belong to the same week: fold them into it.
function mergeSplitWeeks(bars: Bar[]): void {
  let w = 0
  for (let i = 1; i < bars.length; i++) {
    const p = bars[w]
    const b = bars[i]
    if (b.time - p.time < 604800 - DAY) {
      if (b.high > p.high) p.high = b.high
      if (b.low < p.low) p.low = b.low
      p.close = b.close
      p.volume = (p.volume ?? 0) + (b.volume ?? 0)
    } else bars[++w] = b
  }
  bars.length = w + 1
}

const TYPES = new Set([
  'EQUITY',
  'ETF',
  'INDEX',
  'CRYPTOCURRENCY',
  'CURRENCY',
  'FUTURE',
  'MUTUALFUND'
])

async function search(query: string, signal?: AbortSignal): Promise<ProviderSymbol[]> {
  const q = query.trim()
  if (!q) return []
  const json = (await getJson(
    '/v1/finance/search?quotesCount=12&newsCount=0&listsCount=0&q=' + encodeURIComponent(q),
    signal
  )) as {
    quotes?: Array<{
      symbol?: string
      shortname?: string
      longname?: string
      quoteType?: string
      exchDisp?: string
    }>
  } | null
  const out: ProviderSymbol[] = []
  for (const x of json?.quotes ?? []) {
    if (!x.symbol || (x.quoteType && !TYPES.has(x.quoteType))) continue
    out.push({
      id: x.symbol,
      label: cleanTicker(x.symbol),
      name: x.longname ?? x.shortname,
      exchange: normalizeExchange(x.exchDisp),
      type: x.quoteType
    })
  }
  return out
}

async function quotes(symbols: string[], signal?: AbortSignal): Promise<Record<string, Quote>> {
  const out: Record<string, Quote> = {}
  await Promise.all(
    symbols.map(async (s) => {
      try {
        const json = (await getJson(
          '/v8/finance/chart/' + encodeURIComponent(s) + '?interval=1d&range=5d',
          signal
        )) as ChartJson | null
        const m = json?.chart?.result?.[0]?.meta
        const price = m?.regularMarketPrice
        const prev = m?.chartPreviousClose ?? m?.previousClose
        if (typeof price === 'number' && typeof prev === 'number' && prev !== 0) {
          out[s] = { price, changePct: ((price - prev) / prev) * 100 }
        }
      } catch {
        // skip this symbol
      }
    })
  )
  return out
}

async function info(
  symbol: string,
  signal?: AbortSignal
): Promise<{ type?: string; exchange?: string; open: boolean | null }> {
  const json = (await getJson(
    '/v8/finance/chart/' + encodeURIComponent(symbol) + '?interval=1d&range=1d',
    signal
  )) as ChartJson | null
  const m = json?.chart?.result?.[0]?.meta
  const reg = m?.currentTradingPeriod?.regular
  const now = Math.floor(Date.now() / 1000)
  const open =
    reg && typeof reg.start === 'number' && typeof reg.end === 'number'
      ? now >= reg.start && now < reg.end
      : null
  return {
    type: m?.instrumentType,
    exchange: normalizeExchange(m?.fullExchangeName ?? m?.exchangeName),
    open
  }
}

// Unofficial quote stream: JSON {type:'pricing', message:<base64 protobuf PricingData>}; id (1), price (2) and
// time (3, sint64 ms) are read. Yahoo may refuse the connection; the chart then keeps polling.
const live: DataProvider['live'] = {
  kind: 'ticks',
  open(symbol, _step, onUpdate, onState) {
    return openSocket({
      url: () => wsTarget('yahoo', '/?version=2'),
      hello: (ws) => ws.send(JSON.stringify({ subscribe: [symbol] })),
      message: (data) => {
        const m = JSON.parse(String(data)) as { type?: string; message?: string }
        if (m.type !== 'pricing' || !m.message) return false
        const f = protoFields(Uint8Array.from(atob(m.message), (c) => c.charCodeAt(0)))
        const id = f.find((x) => x.field === 1)
        const price = f.find((x) => x.field === 2)?.num
        if (!id || !price || new TextDecoder().decode(id.bytes) !== symbol) return false
        // zigzag; only positive times are expected
        const raw = (f.find((x) => x.field === 3)?.num ?? 0) / 2
        const sec = raw > 1e11 ? raw / 1000 : raw
        onUpdate({ price, time: Math.floor(sec > 0 ? sec : Date.now() / 1000) })
        return true
      },
      onState
    })
  }
}

export const yahoo: DataProvider = {
  live,
  id: 'yahoo',
  name: 'Yahoo Finance (stocks, ETFs, FX, crypto)',
  symbols: [
    { id: 'AAPL', label: 'AAPL', name: 'Apple Inc.' },
    { id: 'MSFT', label: 'MSFT', name: 'Microsoft Corp.' },
    { id: 'NVDA', label: 'NVDA', name: 'NVIDIA Corp.' },
    { id: 'TSLA', label: 'TSLA', name: 'Tesla, Inc.' },
    { id: 'SPY', label: 'SPY', name: 'SPDR S&P 500 ETF' }
  ],
  fetchBars,
  nativeInterval,
  quotes,
  info,
  search
}
