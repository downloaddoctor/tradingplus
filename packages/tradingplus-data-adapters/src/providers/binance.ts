import { finalize, toBar } from '../normalize'
import { apiFetch, registerApi, wsTarget } from '../api'
import { openSocket } from './live'
import type { Bar } from '../types'
import type { DataProvider, FetchRange, ProviderSymbol, Quote } from './types'

// Binance public market data mirror: CORS enabled, no key, 1000 klines per request.
const BASE = '/api/v3/klines'
const LIMIT = 1000

registerApi({
  id: 'binance',
  name: 'Binance',
  base: 'https://data-api.binance.vision',
  ws: 'wss://data-stream.binance.vision'
})
const MAX_REQUESTS = 200

// Native kline intervals (seconds -> Binance code). Others (2m, 10m, 45m, 3h) are built from a smaller native one.
const NATIVE: Array<[number, string]> = [
  [60, '1m'],
  [180, '3m'],
  [300, '5m'],
  [900, '15m'],
  [1800, '30m'],
  [3600, '1h'],
  [7200, '2h'],
  [14400, '4h'],
  [21600, '6h'],
  [28800, '8h'],
  [43200, '12h'],
  [86400, '1d'],
  [259200, '3d'],
  [604800, '1w']
]

export function nativeInterval(sec: number): number {
  let best = 60
  for (const [s] of NATIVE) if (s <= sec && sec % s === 0) best = s
  return best
}

async function fetchBars(r: FetchRange): Promise<Bar[]> {
  const step = nativeInterval(r.interval ?? 60)
  const code = NATIVE.find(([s]) => s === step)?.[1] ?? '1m'
  const bars: Bar[] = []
  const first = r.from * 1000
  let start = first
  let end = r.to * 1000
  // partial: newest page first (endTime only), so the bars held after a failure always reach the newest one
  for (let n = 0; n < MAX_REQUESTS && start < end; n++) {
    const url =
      BASE +
      '?symbol=' +
      encodeURIComponent(r.symbol) +
      '&interval=' +
      code +
      '&limit=' +
      LIMIT +
      (r.partial ? '' : '&startTime=' + start) +
      '&endTime=' +
      end
    let rows: unknown[][]
    try {
      const res = await apiFetch('binance', url, { signal: r.signal })
      if (!res.ok) throw new Error('Binance HTTP ' + res.status)
      rows = (await res.json()) as unknown[][]
    } catch (e) {
      if (!r.partial || bars.length === 0 || r.signal?.aborted) throw e
      break
    }
    if (!Array.isArray(rows)) break
    // endTime-only pages: an empty one, or a short one lying wholly inside the range, is all the history Binance has
    if (r.partial && rows.length < LIMIT && (rows.length === 0 || Number(rows[0][0]) >= first))
      r.onEnd?.('start')
    if (rows.length === 0) break
    for (const k of rows) {
      const b = Number(k[0]) >= first ? toBar(k[0], k[1], k[2], k[3], k[4], k[5]) : null
      if (b) bars.push(b)
    }
    r.onProgress?.(bars.length)
    if (rows.length < LIMIT) break
    if (r.partial) end = Number(rows[0][0]) - 1
    else start = Number(rows[rows.length - 1][0]) + step * 1000
  }
  return finalize(bars, 0).bars
}

const TICKER = '/api/v3/ticker/24hr'

async function quotes(symbols: string[], signal?: AbortSignal): Promise<Record<string, Quote>> {
  const url = TICKER + '?symbols=' + encodeURIComponent(JSON.stringify(symbols))
  const res = await apiFetch('binance', url, { signal })
  if (!res.ok) throw new Error('Binance HTTP ' + res.status)
  const rows = (await res.json()) as {
    symbol: string
    lastPrice: string
    priceChangePercent: string
  }[]
  const out: Record<string, Quote> = {}
  for (const r of rows) {
    const price = Number(r.lastPrice)
    const changePct = Number(r.priceChangePercent)
    if (Number.isFinite(price) && Number.isFinite(changePct)) out[r.symbol] = { price, changePct }
  }
  return out
}

const PRICES = '/api/v3/ticker/price'
let allSymbols: Promise<string[]> | null = null

// One lightweight request (every symbol + price, ~100 KB), cached for the session.
function listSymbols(signal?: AbortSignal): Promise<string[]> {
  if (!allSymbols) {
    allSymbols = apiFetch('binance', PRICES, { signal })
      .then((res) => {
        if (!res.ok) throw new Error('Binance HTTP ' + res.status)
        return res.json() as Promise<{ symbol: string }[]>
      })
      .then((rows) => rows.map((r) => r.symbol).filter((s) => s.endsWith('USDT')))
      .catch((e) => {
        allSymbols = null
        throw e
      })
  }
  return allSymbols
}

async function search(query: string, signal?: AbortSignal): Promise<ProviderSymbol[]> {
  const q = query
    .trim()
    .toUpperCase()
    .replace(/[/\s-]/g, '')
  if (!q) return []
  const all = await listSymbols(signal)
  const starts: string[] = []
  const has: string[] = []
  for (const s of all) {
    if (s.startsWith(q)) starts.push(s)
    else if (s.includes(q)) has.push(s)
  }
  return [...starts, ...has].slice(0, 20).map((s) => ({
    id: s,
    label: s.slice(0, -4) + '/USDT',
    name: s.slice(0, -4) + ' / Tether',
    exchange: 'Binance',
    type: 'CRYPTOCURRENCY'
  }))
}

interface KlineMsg {
  k?: { t: number; o: string; h: string; l: string; c: string; v: string; x: boolean }
}

const live: DataProvider['live'] = {
  kind: 'bars',
  open(symbol, step, onUpdate, onState) {
    const code = NATIVE.find(([s]) => s === step)?.[1]
    if (!code) return () => {}
    return openSocket({
      url: () => wsTarget('binance', '/ws/' + symbol.toLowerCase() + '@kline_' + code),
      message: (data) => {
        const k = (JSON.parse(String(data)) as KlineMsg).k
        if (!k) return false
        const bar = {
          time: Math.floor(k.t / 1000),
          open: Number(k.o),
          high: Number(k.h),
          low: Number(k.l),
          close: Number(k.c),
          volume: Number(k.v)
        }
        onUpdate({ bar, closed: k.x })
        return true
      },
      onState
    })
  }
}

export const binance: DataProvider = {
  live,
  labelOf: (s) => s.replace(/USDT$/, '/USDT'),
  id: 'binance',
  name: 'Binance (crypto spot)',
  symbols: [
    { id: 'BTCUSDT', label: 'BTC/USDT' },
    { id: 'ETHUSDT', label: 'ETH/USDT' },
    { id: 'SOLUSDT', label: 'SOL/USDT' },
    { id: 'BNBUSDT', label: 'BNB/USDT' },
    { id: 'XRPUSDT', label: 'XRP/USDT' },
    { id: 'DOGEUSDT', label: 'DOGE/USDT' }
  ],
  fetchBars,
  nativeInterval,
  quotes,
  info: async () => ({ type: 'CRYPTOCURRENCY', exchange: 'Binance', open: true }),
  search
}
