import {
  apiCall,
  getCredential,
  hasCredential,
  registerApi,
  setCredential,
  wsTarget
} from '../../api'
import { openSocket } from '../../providers/live'
import { registerBroker } from '../registry'
import { normalizeExchange } from '../../exchange'
import { protoFields } from '../../providers/proto'
import type { ApiEndpoint, CallArgs } from '../../api'
import { finalize, toBar } from '../../normalize'
import type { Bar } from '../../types'
import type { DataProvider, FetchRange, ProviderSymbol, Quote } from '../../providers/types'

// Upstox API (https://upstox.com/developer/api-documentation/, spec https://api.upstox.com/v2/api-docs). Bearer
// token. The Connect dialog takes a pasted token (Analytics Token, or the daily one from the developer apps page),
// so the app secret never has to be typed here; upstoxLoginUrl + the 'token' endpoint cover the OAuth flow in code.
const ROUTES = {
  token: 'POST /v2/login/authorization/token',
  totpToken: 'POST /v2/totp-login/authorization/token',
  tokenRequest: 'POST /v3/login/auth/token/request/{client_id}',
  logout: 'DELETE /v2/logout',
  profile: 'GET /v2/user/profile',
  funds: 'GET /v3/user/get-funds-and-margin',
  staticIps: 'GET /v2/user/ip',
  updateStaticIps: 'PUT /v2/user/ip',
  killSwitch: 'GET /v2/user/kill-switch',
  updateKillSwitch: 'POST /v2/user/kill-switch',
  payins: 'GET /v2/user/payments/payin',
  payouts: 'GET /v2/user/payments/payout',
  payoutModes: 'GET /v2/user/payments/payout/modes',
  requestPayout: 'POST /v2/user/payments/payout',
  modifyPayout: 'PUT /v2/user/payments/payout/{transaction_id}',
  cancelPayout: 'DELETE /v2/user/payments/payout/{transaction_id}',
  placeOrder: 'POST /v3/order/place',
  modifyOrder: 'PUT /v3/order/modify',
  cancelOrder: 'DELETE /v3/order/cancel',
  placeMultiOrder: 'POST /v2/order/multi/place',
  cancelMultiOrder: 'DELETE /v2/order/multi/cancel',
  exitPositions: 'POST /v2/order/positions/exit',
  orderBook: 'GET /v2/order/retrieve-all',
  orderDetails: 'GET /v2/order/details',
  orderHistory: 'GET /v2/order/history',
  orderTrades: 'GET /v2/order/trades',
  trades: 'GET /v2/order/trades/get-trades-for-day',
  gttOrders: 'GET /v3/order/gtt',
  placeGtt: 'POST /v3/order/gtt/place',
  modifyGtt: 'PUT /v3/order/gtt/modify',
  cancelGtt: 'DELETE /v3/order/gtt/cancel',
  holdings: 'GET /v2/portfolio/long-term-holdings',
  positions: 'GET /v2/portfolio/short-term-positions',
  mtfPositions: 'GET /v3/portfolio/mtf-positions',
  convertPosition: 'PUT /v2/portfolio/convert-position',
  margin: 'POST /v2/charges/margin',
  brokerage: 'GET /v2/charges/brokerage',
  historicalTrades: 'GET /v2/charges/historical-trades',
  pnlMeta: 'GET /v2/trade/profit-loss/metadata',
  pnlData: 'GET /v2/trade/profit-loss/data',
  pnlCharges: 'GET /v2/trade/profit-loss/charges',
  mfOrders: 'GET /v2/mf/orders',
  mfOrder: 'GET /v2/mf/orders/{order_id}',
  mfHoldings: 'GET /v2/mf/holdings',
  mfSips: 'GET /v2/mf/sips',
  ipos: 'GET /v2/ipos',
  ipo: 'GET /v2/ipos/{id}',
  ipoOrders: 'GET /v2/ipos/orders',
  ipoOrder: 'GET /v2/ipos/orders/{order_id}',
  applyIpo: 'POST /v2/ipos/orders',
  cancelIpo: 'DELETE /v2/ipos/orders/{order_id}',
  searchInstruments: 'GET /v2/instruments/search',
  ltp: 'GET /v3/market-quote/ltp',
  ohlc: 'GET /v3/market-quote/ohlc',
  quotes: 'GET /v3/market-quote/quotes',
  optionGreeks: 'GET /v3/market-quote/option-greek',
  candles: 'GET /v3/historical-candle/{instrumentKey}/{unit}/{interval}/{to_date}/{from_date}',
  candlesTo: 'GET /v3/historical-candle/{instrumentKey}/{unit}/{interval}/{to_date}',
  intradayCandles: 'GET /v3/historical-candle/intraday/{instrumentKey}/{unit}/{interval}',
  expiries: 'GET /v2/expired-instruments/expiries',
  expiredOptions: 'GET /v2/expired-instruments/option/contract',
  expiredFutures: 'GET /v2/expired-instruments/future/contract',
  expiredCandles:
    'GET /v2/expired-instruments/historical-candle/{expired_instrument_key}/{interval}/{to_date}/{from_date}',
  optionContracts: 'GET /v2/option/contract',
  optionChain: 'GET /v2/option/chain',
  marketHolidays: 'GET /v2/market/holidays',
  marketHoliday: 'GET /v2/market/holidays/{date}',
  marketTimings: 'GET /v2/market/timings/{date}',
  marketStatus: 'GET /v2/market/status/{exchange}',
  pcr: 'GET /v2/market/pcr',
  oi: 'GET /v2/market/oi',
  changeOi: 'GET /v2/market/change-oi',
  maxPain: 'GET /v2/market/max-pain',
  fii: 'GET /v2/market/fii',
  dii: 'GET /v2/market/dii',
  smartOptions: 'GET /v2/market/smartlist/options',
  smartFutures: 'GET /v2/market/smartlist/futures',
  smartMtf: 'GET /v2/market/smartlist/mtf',
  news: 'GET /v2/news',
  balanceSheet: 'GET /v2/fundamentals/{isin}/balance-sheet',
  cashFlow: 'GET /v2/fundamentals/{isin}/cash-flow',
  incomeStatement: 'GET /v2/fundamentals/{isin}/income-statement',
  keyRatios: 'GET /v2/fundamentals/{isin}/key-ratios',
  companyProfile: 'GET /v2/fundamentals/{isin}/profile',
  shareHoldings: 'GET /v2/fundamentals/{isin}/share-holdings',
  corporateActions: 'GET /v2/fundamentals/{isin}/corporate-actions',
  competitors: 'GET /v2/fundamentals/{instrument_key}/competitors',
  marketFeedAuthorize: 'GET /v3/feed/market-data-feed/authorize',
  portfolioFeedAuthorize: 'GET /v2/feed/portfolio-stream-feed/authorize',
  events: 'POST /v2/events',
  usPlaceOrder: 'POST /v2/us/order/place',
  usCancelOrder: 'DELETE /v2/us/order/cancel',
  usOrderBook: 'GET /v2/us/order/retrieve-all',
  usOrderDetails: 'GET /v2/us/order/details',
  usEstimate: 'POST /v2/us/order/estimate',
  usMargin: 'POST /v2/us/charges/margin',
  usHoldings: 'GET /v2/us/portfolio/holdings',
  usFunds: 'GET /v2/us/funds',
  usMarketStatus: 'GET /v2/us/market/status',
  usMarketTimings: 'GET /v2/us/market/timings/{date}',
  usMarketHolidays: 'GET /v2/us/market/holidays',
  usMarketHoliday: 'GET /v2/us/market/holidays/{date}'
}

export type UpstoxEndpoint = keyof typeof ROUTES

// single-order calls use the order host
const HFT = new Set<string>(['placeOrder', 'modifyOrder', 'cancelOrder'])
const NO_AUTH = new Set<string>(['token', 'totpToken', 'tokenRequest'])

const endpoints: Record<string, ApiEndpoint> = {}
for (const [name, route] of Object.entries(ROUTES)) {
  const [method, path] = route.split(' ')
  endpoints[name] = {
    method,
    path,
    host: HFT.has(name) ? 'hft' : undefined,
    auth: NO_AUTH.has(name) ? false : undefined,
    body: name === 'token' ? 'form' : 'json'
  }
}

registerApi({
  id: 'upstox',
  name: 'Upstox',
  // a rejected token (401 / UDAPI100050 'Invalid token') is a dead login; a static-IP refusal is not; a data-only Analytics Token never expires, so it is never dropped
  expired: (status, body) => {
    const errors = (body as { errors?: Array<{ errorCode?: string }> } | null)?.errors
    return (
      upstoxCaps()?.portfolio !== false &&
      (status === 401 || !!errors?.some((e) => e.errorCode === 'UDAPI100050'))
    )
  },
  base: 'https://api.upstox.com',
  bases: { hft: 'https://api-hft.upstox.com' },
  auth: { type: 'bearer' },
  headers: { accept: 'application/json' },
  endpoints,
  connect: {
    steps: [
      {
        title: 'Token',
        hint: 'Paste an Access Token (trading + account) or an Analytics Token (market data only) from account.upstox.com/developer/apps. The profile call tells which one it is.',
        fields: [{ name: 'token', label: 'Token', type: 'password' }],
        submit: 'Connect',
        run: (v) => upstoxConnect(v.token)
      }
    ],
    // an Analytics Token may refuse Logout; the stored token is cleared either way
    disconnect: async () => {
      await upstoxCall('logout', { quiet: true }).catch(() => undefined)
    }
  }
})

/** Calls any Upstox endpoint by name (see ROUTES); an error reply throws with Upstox's message. */
export async function upstoxCall<T = unknown>(name: UpstoxEndpoint, args?: CallArgs): Promise<T> {
  const res = await apiCall('upstox', name, args)
  const json = (await res.json().catch(() => null)) as {
    data?: unknown
    errors?: Array<{ message?: string; errorCode?: string }>
  } | null
  if (!res.ok || !json) {
    const e = json?.errors?.[0]
    throw Object.assign(new Error(e?.message ?? 'Upstox HTTP ' + res.status), {
      code: e?.errorCode
    })
  }
  return json as T
}

/** Available margin; login = the saved credentials of an account that is not the logged in one. */
export async function upstoxFunds(login?: Record<string, string>): Promise<number> {
  const r = await upstoxCall<{
    data?: { available_margin?: number; equity?: { available_margin?: number } }
  }>(
    'funds',
    // quiet: a dead saved login must not log out the current one
    login ? { headers: { authorization: 'Bearer ' + login.upstox }, quiet: true } : undefined
  )
  const d = r.data ?? {}
  return Number(d.available_margin ?? d.equity?.available_margin ?? 0)
}

/** Stores the token after one quote call proves Upstox accepts it. */
export async function upstoxConnect(token: string): Promise<void> {
  setCredential('upstox', token.trim())
  try {
    await upstoxCall('ltp', { query: { instrument_key: 'NSE_INDEX|Nifty 50' }, quiet: true })
    // the quote call proves the token; any failed profile call (static IP error included) means an Analytics Token
    const profile = await upstoxCall<{ data?: { user_id?: string; user_name?: string } }>(
      'profile',
      { quiet: true }
    ).catch(() => null)
    setCredential(
      'upstox:caps',
      JSON.stringify({
        tok: token.trim().slice(-12),
        portfolio: !!profile,
        id: profile?.data?.user_id,
        name: profile?.data?.user_name
      })
    )
    // tell the listeners again, now that the capabilities are stored
    setCredential('upstox', token.trim())
  } catch (e) {
    // token rejected: forget it
    setCredential('upstox', null)
    throw e
  }
}

/** What the stored Upstox token can do; null when unknown (older connection). portfolio=false: data only (Analytics Token). */
export function upstoxCaps(): { portfolio: boolean; id?: string; name?: string } | null {
  try {
    const c = JSON.parse(getCredential('upstox:caps') ?? 'null') as {
      tok: string
      portfolio: boolean
      id?: string
      name?: string
    } | null
    const t = getCredential('upstox')
    return c && t && c.tok === t.slice(-12)
      ? { portfolio: c.portfolio, id: c.id, name: c.name }
      : null
  } catch {
    return null
  }
}

/** Step 1 of OAuth: the login page that redirects back with ?code=. */
export function upstoxLoginUrl(clientId: string, redirectUri: string): string {
  return (
    'https://api.upstox.com/v2/login/authorization/dialog?response_type=code&client_id=' +
    encodeURIComponent(clientId) +
    '&redirect_uri=' +
    encodeURIComponent(redirectUri)
  )
}

export interface UpstoxOrder {
  instrument_token: string
  quantity: number
  transaction_type: 'BUY' | 'SELL'
  order_type: 'MARKET' | 'LIMIT' | 'SL' | 'SL-M'
  product: 'I' | 'D' | 'MTF'
  price?: number
  validity?: 'DAY' | 'IOC'
  trigger_price?: number
  disclosed_quantity?: number
  is_amo?: boolean
  slice?: boolean
  tag?: string
  market_protection?: number
}

export const upstoxPlaceOrder = (o: UpstoxOrder) =>
  upstoxCall('placeOrder', {
    body: {
      price: 0,
      validity: 'DAY',
      trigger_price: 0,
      disclosed_quantity: 0,
      is_amo: false,
      ...o
    }
  })

export interface UpstoxOrderChange {
  order_id: string
  order_type: UpstoxOrder['order_type']
  validity: 'DAY' | 'IOC'
  price: number
  trigger_price: number
  quantity?: number
  disclosed_quantity?: number
}

export const upstoxModifyOrder = (o: UpstoxOrderChange) => upstoxCall('modifyOrder', { body: o })
export const upstoxCancelOrder = (orderId: string) =>
  upstoxCall('cancelOrder', { query: { order_id: orderId } })

// ---- chart data ----
const DAY = 86400
const IST = 19800
// seconds -> v3 unit and interval; other timeframes are aggregated by the app
const NATIVE: Array<[number, string, number]> = [
  [60, 'minutes', 1],
  [180, 'minutes', 3],
  [300, 'minutes', 5],
  [900, 'minutes', 15],
  [1800, 'minutes', 30],
  [3600, 'hours', 1],
  [DAY, 'days', 1],
  [604800, 'weeks', 1]
]

function nativeInterval(sec: number): number {
  let best = 60
  for (const [s] of NATIVE) if (s <= sec && sec % s === 0) best = s
  return best
}

const istDate = (t: number) => new Date((t + IST) * 1000).toISOString().slice(0, 10)

interface CandleJson {
  data?: { candles?: unknown[][] }
}

async function fetchBars(r: FetchRange): Promise<Bar[]> {
  if (!hasCredential('upstox')) throw new Error('Connect Upstox in Providers first')
  const step = nativeInterval(r.interval ?? 60)
  const [, unit, interval] = NATIVE.find(([s]) => s === step) ?? NATIVE[0]
  // per-request span and first available date, from the Historical Candle V3 docs
  const window = step <= 900 ? 28 * DAY : step < DAY ? 89 * DAY : 3650 * DAY
  const first = Date.parse(step < DAY ? '2022-01-01' : '2000-01-01') / 1000
  const now = Math.floor(Date.now() / 1000)
  const end = Math.min(r.to, now)
  const bars: Bar[] = []
  const add = (json: CandleJson) => {
    for (const c of json.data?.candles ?? []) {
      const b = toBar(c[0], c[1], c[2], c[3], c[4], c[5])
      if (!b) continue
      // daily and weekly candles are stamped at IST midnight: move to UTC midnight of the same date
      if (step >= DAY) b.time += IST
      if (b.time >= r.from && b.time <= r.to) bars.push(b)
    }
    r.onProgress?.(bars.length)
  }
  const path = { instrumentKey: r.symbol, unit, interval }
  const requests: Array<() => Promise<CandleJson>> = []
  for (let start = Math.max(r.from, first); start < end; start += window) {
    const stop = Math.min(end, start + window)
    requests.push(() =>
      upstoxCall<CandleJson>('candles', {
        path: { ...path, to_date: istDate(stop), from_date: istDate(start) },
        signal: r.signal
      })
    )
  }
  // the historical endpoint stops before the current trading day
  const today = Date.parse(istDate(now)) / 1000 - IST
  if (end >= today && step <= DAY) {
    requests.push(() => upstoxCall<CandleJson>('intradayCandles', { path, signal: r.signal }))
  }
  // partial: newest request first; a failing older one (before the listing date) keeps what is already held
  if (r.partial) requests.reverse()
  for (const request of requests) {
    try {
      add(await request())
    } catch (e) {
      if (!r.partial || bars.length === 0 || r.signal?.aborted) throw e
      break
    }
  }
  return finalize(bars, 0).bars
}

async function quotes(symbols: string[], signal?: AbortSignal): Promise<Record<string, Quote>> {
  const out: Record<string, Quote> = {}
  if (!hasCredential('upstox') || !symbols.length) return out
  const json = await upstoxCall<{
    data?: Record<string, { instrument_token: string; last_price: number; cp?: number }>
  }>('ltp', { query: { instrument_key: symbols.join(',') }, signal })
  for (const [key, q] of Object.entries(json.data ?? {})) {
    remember(q.instrument_token, key.slice(key.indexOf(':') + 1))
    if (q.cp) {
      out[q.instrument_token] = {
        price: q.last_price,
        changePct: ((q.last_price - q.cp) / q.cp) * 100
      }
    }
  }
  return out
}

async function search(query: string, signal?: AbortSignal): Promise<ProviderSymbol[]> {
  const q = query.trim()
  if (!q || !hasCredential('upstox')) return []
  const json = await upstoxCall<{
    data?: Array<{
      instrument_key: string
      trading_symbol: string
      name?: string
      segment: string
      instrument_type?: string
    }>
  }>('searchInstruments', { query: { query: q.slice(0, 50), records: 20 }, signal })
  for (const x of json.data ?? []) {
    remember(x.instrument_key, x.trading_symbol)
    keepLimits(x)
  }
  return (json.data ?? []).map((x) => ({
    id: x.instrument_key,
    label: x.trading_symbol,
    name: x.name,
    exchange: normalizeExchange(x.segment),
    type: x.segment.endsWith('_INDEX')
      ? 'INDEX'
      : x.segment.endsWith('_EQ')
        ? 'EQUITY'
        : x.instrument_type === 'FUT'
          ? 'FUTURE'
          : x.instrument_type
  }))
}

// names seen in search and quote replies, kept so alerts and drawings stay readable after a reload
const LABELS_KEY = 'tradingplus.upstoxLabels'

function loadLabels(): Array<[string, string]> {
  try {
    return Object.entries(JSON.parse(localStorage.getItem(LABELS_KEY) ?? '{}'))
  } catch {
    return []
  }
}

const labels = new Map<string, string>(loadLabels())

function remember(symbol: string, label: string): void {
  if (labels.get(symbol) === label) return
  labels.set(symbol, label)
  try {
    localStorage.setItem(LABELS_KEY, JSON.stringify(Object.fromEntries(labels)))
  } catch {
    // storage blocked: names last for this page
  }
}

interface Limits {
  tickSize?: number
  lotSize?: number
  freezeQty?: number
}
const limits = new Map<string, Limits>()

// the instrument reply gives tick_size in paise (5.0 = 0.05)
function keepLimits(x: {
  instrument_key: string
  tick_size?: number
  lot_size?: number
  freeze_quantity?: number
}): void {
  limits.set(x.instrument_key, {
    tickSize: x.tick_size ? x.tick_size / 100 : undefined,
    lotSize: x.lot_size || undefined,
    freezeQty: x.freeze_quantity || undefined
  })
}

// an equity key is found by its ISIN, a contract only by its trading symbol
async function loadLimits(symbol: string, label?: string, signal?: AbortSignal): Promise<Limits> {
  const [segment, code] = symbol.split('|')
  const query = segment.endsWith('_EQ') ? code : label
  if (!limits.has(symbol) && query && !segment.endsWith('_INDEX') && hasCredential('upstox')) {
    try {
      const json = await upstoxCall<{ data?: Array<Parameters<typeof keepLimits>[0]> }>(
        'searchInstruments',
        { query: { query: query.slice(0, 50), records: 30 }, signal }
      )
      for (const x of json.data ?? []) keepLimits(x)
    } catch {
      // without limits the order form uses its defaults
    }
  }
  return limits.get(symbol) ?? {}
}

// An instrument key (NSE_EQ|INE002A01018) is unreadable. The LTP reply is keyed 'SEGMENT:TRADINGSYMBOL', which names
// any instrument, including derivatives.
async function info(
  symbol: string,
  signal?: AbortSignal
): Promise<Awaited<ReturnType<NonNullable<DataProvider['info']>>>> {
  const segment = symbol.split('|')[0]
  let label = upstox.symbols.find((s) => s.id === symbol)?.label ?? labels.get(symbol)
  if (!label && hasCredential('upstox')) {
    const json = await upstoxCall<{ data?: Record<string, unknown> }>('ltp', {
      query: { instrument_key: symbol },
      signal
    })
    const key = Object.keys(json.data ?? {})[0]
    if (key) {
      label = key.slice(key.indexOf(':') + 1)
      remember(symbol, label)
    }
  }
  const type = segment.endsWith('_INDEX') ? 'INDEX' : segment.endsWith('_EQ') ? 'EQUITY' : undefined
  return {
    type,
    exchange: normalizeExchange(segment),
    open: indiaMarketOpen(segment),
    label,
    ...(await loadLimits(symbol, label, signal))
  }
}

// Upstox sends no market status, so the fixed Indian session hours (IST, Mon-Fri) decide: NSE/BSE 09:15-15:30,
// MCX 09:00-23:30. Exchange holidays are not known, so those days still read as open.
function indiaMarketOpen(segment: string): boolean | null {
  const ist = new Date(Date.now() + 330 * 60000)
  const day = ist.getUTCDay()
  const min = ist.getUTCHours() * 60 + ist.getUTCMinutes()
  if (segment.startsWith('MCX_')) return day >= 1 && day <= 5 && min >= 540 && min < 1410
  if (/^(NSE|BSE|NCD|BCD)_/.test(segment)) return day >= 1 && day <= 5 && min >= 555 && min < 930
  return null
}

// Market Data Feed V3 in ltpc mode: a single-use URL per connection, JSON requests sent as binary, protobuf replies
// (MarketDataFeed.proto): FeedResponse type (1), feeds (2) -> Feed.ltpc (1) -> ltp (1) and ltt (2, ms).
function decodeTick(buf: Uint8Array, symbol: string): { price: number; time: number } | null {
  const res = protoFields(buf)
  // only live_feed (1): the initial snapshot is already covered by the candle fetch
  if (res.find((f) => f.field === 1)?.num !== 1) return null
  for (const entry of res) {
    if (entry.field !== 2) continue
    const pair = protoFields(entry.bytes)
    const key = pair.find((f) => f.field === 1)
    const feed = pair.find((f) => f.field === 2)
    if (!key || !feed || new TextDecoder().decode(key.bytes) !== symbol) continue
    const ltpc = protoFields(feed.bytes).find((f) => f.field === 1)
    if (!ltpc) return null
    const values = protoFields(ltpc.bytes)
    const price = values.find((f) => f.field === 1)?.num
    const ms = values.find((f) => f.field === 2)?.num
    return price && ms ? { price, time: Math.floor(ms / 1000) } : null
  }
  return null
}

const live: DataProvider['live'] = {
  kind: 'ticks',
  // Upstox allows 2 connections per user and the chart uses one
  maxSockets: 1,
  open(symbol, _step, onUpdate, onState) {
    return openSocket({
      url: async () => {
        if (!hasCredential('upstox')) throw new Error('Upstox not connected')
        const auth = await upstoxCall<{ data?: { authorized_redirect_uri?: string } }>(
          'marketFeedAuthorize'
        )
        const url = auth.data?.authorized_redirect_uri
        if (!url) throw new Error('Upstox gave no feed URL')
        return wsTarget('upstox', url)
      },
      hello: (ws) => {
        const request = {
          guid: String(Date.now()),
          method: 'sub',
          data: { mode: 'ltpc', instrumentKeys: [symbol] }
        }
        ws.send(new TextEncoder().encode(JSON.stringify(request)))
      },
      message: (data) => {
        if (typeof data === 'string') return false
        const tick = decodeTick(new Uint8Array(data), symbol)
        if (tick) onUpdate(tick)
        return !!tick
      },
      onState
    })
  }
}

registerBroker({
  id: 'upstox',
  name: 'Upstox',
  slots: ['upstox', 'upstox:caps'],
  exits: true,
  // a data-only Analytics Token connects but cannot trade
  usable: () => hasCredential('upstox') && upstoxCaps()?.portfolio === true,
  isFullLogin: (creds) => {
    try {
      return JSON.parse(creds['upstox:caps'] ?? 'null')?.portfolio === true
    } catch {
      return false
    }
  },
  ident: () => upstoxCaps()?.id ?? '',
  holderName: () => upstoxCaps()?.name,
  funds: (login) => upstoxFunds(login)
})

export const upstox: DataProvider = {
  live,
  labelOf: (s) => labels.get(s) ?? s,
  id: 'upstox',
  name: 'Upstox (NSE, BSE, MCX; token needed)',
  symbols: [
    { id: 'NSE_INDEX|Nifty 50', label: 'NIFTY 50' },
    { id: 'NSE_INDEX|Nifty Bank', label: 'BANKNIFTY' },
    { id: 'NSE_EQ|INE002A01018', label: 'RELIANCE' }
  ],
  fetchBars,
  nativeInterval,
  quotes,
  info,
  search
}
