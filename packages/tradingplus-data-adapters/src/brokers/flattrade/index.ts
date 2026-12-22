import {
  apiCall,
  apiJson,
  getCredential,
  hasCredential,
  registerApi,
  setCredential,
  wsTarget
} from '../../api'
import type { ApiEndpoint } from '../../api'
import { registerBroker } from '../registry'
import { finalize, toBar } from '../../normalize'
import { openSocket } from '../../providers/live'
import type { Bar } from '../../types'
import type {
  DataProvider,
  FetchRange,
  LiveUpdate,
  ProviderSymbol,
  Quote
} from '../../providers/types'

// Flattrade Pi API (github.com/flattrade/pythonAPI, a Noren OMS). Every call is POST <base>/<route> with the raw
// text body 'jData=<json>&jKey=<token>'. Login: auth.flattrade.in gives a request code, which is exchanged for the day
// token (it expires at 05:00 IST). Only the token and the client id are stored, never the API secret.
// Symbol id = '<exchange>:<trading symbol>:<token>', e.g. 'NSE:RELIANCE-EQ:2885'.
const ROUTES = [
  'Logout',
  'MWList',
  'MarketWatch',
  'AddMultiScripsToMW',
  'DeleteMultiMWScrips',
  'PlaceOrder',
  'ModifyOrder',
  'CancelOrder',
  'ExitSNOOrder',
  'ProductConversion',
  'OrderBook',
  'TradeBook',
  'SingleOrdHist',
  'SearchScrip',
  'TPSeries',
  'GetOptionChain',
  'Holdings',
  'Limits',
  'PositionBook',
  'GetSecurityInfo',
  'GetQuotes',
  'SpanCalc',
  'GetOptionGreek',
  'EODChartData'
] as const
export type FlattradeRoute = (typeof ROUTES)[number]

const endpoints: Record<string, ApiEndpoint> = {
  token: { method: 'POST', host: 'auth', path: '/trade/apitoken', auth: false, body: 'json' }
}
for (const r of ROUTES) endpoints[r] = { method: 'POST', path: '/' + r, body: 'text' }

registerApi({
  id: 'flattrade',
  name: 'Flattrade',
  base: 'https://piconnect.flattrade.in/PiConnectAPI',
  bases: { auth: 'https://authapi.flattrade.in' },
  ws: 'wss://piconnect.flattrade.in/PiConnectWSAPI/',
  endpoints,
  expired: (_status, body) =>
    /session expired|invalid session/i.test((body as { emsg?: string } | null)?.emsg ?? ''),
  connect: {
    steps: [
      {
        title: 'API key',
        hint: 'Create an API key on wall.flattrade.in (Pi menu). Continue opens the Flattrade login; after it, copy the address of the page you are sent to. Or fill only client id and token if you already have one.',
        fields: [
          { name: 'apikey', label: 'API key', optional: true },
          { name: 'secret', label: 'API secret', type: 'password', optional: true },
          { name: 'uid', label: 'Client id (with a token)', optional: true },
          { name: 'token', label: 'Token (optional)', type: 'password', optional: true }
        ],
        submit: 'Continue',
        run: async (v) => {
          if (v.token?.trim()) {
            await flattradeUseToken(v.uid?.trim() ?? '', v.token.trim())
            return ''
          }
          if (!v.apikey?.trim() || !v.secret?.trim())
            throw new Error('Fill the API key and secret, or a client id and token')
          const url = flattradeLoginUrl(v.apikey.trim())
          globalThis.window?.open(url, '_blank', 'noopener')
          return 'Log in at ' + url
        },
        skipRest: (v) => !!v.token?.trim()
      },
      {
        title: 'Paste the result',
        fields: [{ name: 'code', label: 'Address after login, or its code' }],
        submit: 'Log in',
        run: (v) => flattradeLogin(v.apikey.trim(), v.secret.trim(), v.code.trim())
      }
    ],
    disconnect: flattradeLogout
  }
})

const ACCOUNT_KEY = 'flattrade:account'

export interface FlattradeAccount {
  uid: string
  actid: string
}

export function flattradeAccount(login?: Record<string, string>): FlattradeAccount | null {
  try {
    const raw = login ? login[ACCOUNT_KEY] : getCredential(ACCOUNT_KEY)
    const a = JSON.parse(raw ?? 'null') as FlattradeAccount | null
    return a && a.uid ? a : null
  } catch {
    return null
  }
}

export const flattradeBody = (values: Record<string, unknown>, token: string): string =>
  'jData=' + JSON.stringify(values) + '&jKey=' + token

interface Status {
  stat?: string
  emsg?: string
}

/** Calls any route. uid and actid of the account are added; an empty list reply ('no data') is []. */
export async function flattradeCall<T = Record<string, unknown>>(
  route: FlattradeRoute,
  values: Record<string, unknown> = {},
  opts: { signal?: AbortSignal; login?: Record<string, string>; quiet?: boolean } = {}
): Promise<T> {
  const a = flattradeAccount(opts.login)
  const token = opts.login ? opts.login.flattrade : getCredential('flattrade')
  if (!a || !token) throw new Error('Flattrade not logged in')
  const res = await apiCall('flattrade', route, {
    body: flattradeBody({ uid: a.uid, actid: a.actid, ...values }, token),
    signal: opts.signal,
    quiet: opts.quiet || !!opts.login
  })
  // an error status can still carry the reason in emsg, so the body is read first
  const r = (await res.json().catch(() => null)) as T
  const s = r as Status | null
  if (!res.ok && s?.stat !== 'Not_Ok') throw new Error('Flattrade ' + route + ' HTTP ' + res.status)
  if (s?.stat === 'Not_Ok') {
    if (/no data/i.test(s.emsg ?? '')) return [] as T
    throw new Error(s.emsg || route + ' failed')
  }
  return r
}

export const flattradeLoginUrl = (apiKey: string): string =>
  'https://auth.flattrade.in/?app_key=' + encodeURIComponent(apiKey)

/** Checks a ready made day token and stores it. */
export async function flattradeUseToken(uid: string, token: string): Promise<void> {
  if (!uid) throw new Error('Fill the client id of the token')
  const account = JSON.stringify({ uid, actid: uid })
  await flattradeCall('Limits', {}, { login: { flattrade: token, [ACCOUNT_KEY]: account } })
  setCredential(ACCOUNT_KEY, account)
  setCredential('flattrade', token)
}

/** Exchanges the request code (or the whole redirect address) for the day token. */
export async function flattradeLogin(apiKey: string, secret: string, input: string): Promise<void> {
  const code = /[?&](?:code|request_code)=([^&#\s]+)/.exec(input)?.[1] ?? input
  if (!globalThis.crypto?.subtle)
    throw new Error('Open the app over https or on localhost to log in')
  const hash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(apiKey + code + secret)
  )
  const hex = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
  const r = await apiJson<{ token?: string; client?: string; emsg?: string }>(
    'flattrade',
    'token',
    {
      body: { api_key: apiKey, request_code: code, api_secret: hex }
    }
  )
  if (!r.token || !r.client) throw new Error(r.emsg || 'Login failed')
  setCredential(ACCOUNT_KEY, JSON.stringify({ uid: r.client, actid: r.client }))
  setCredential('flattrade', r.token)
}

export async function flattradeLogout(): Promise<void> {
  try {
    await flattradeCall('Logout', {}, { quiet: true })
  } finally {
    setCredential(ACCOUNT_KEY, null)
    setCredential('flattrade', null)
  }
}

export interface FlattradeOrder {
  exch: string
  tsym: string
  qty: number
  trantype: 'B' | 'S'
  // C delivery, I intraday, M carry forward (F&O, commodity)
  prd: string
  prctyp: 'MKT' | 'LMT' | 'SL-LMT' | 'SL-MKT'
  prc?: number
  trgprc?: number
}

const orderValues = (o: FlattradeOrder) => ({
  ordersource: 'API',
  exch: o.exch,
  tsym: encodeURIComponent(o.tsym),
  qty: String(o.qty),
  prctyp: o.prctyp,
  prc: String(o.prc ?? 0),
  ...(o.trgprc ? { trgprc: String(o.trgprc) } : {}),
  ret: 'DAY'
})

export const flattradePlaceOrder = (o: FlattradeOrder) =>
  flattradeCall('PlaceOrder', {
    ...orderValues(o),
    trantype: o.trantype,
    prd: o.prd,
    dscqty: '0',
    remarks: 'tradingplus'
  })
export const flattradeModifyOrder = (orderNo: string, o: FlattradeOrder) =>
  flattradeCall('ModifyOrder', { ...orderValues(o), norenordno: orderNo })
export const flattradeCancelOrder = (orderNo: string) =>
  flattradeCall('CancelOrder', { ordersource: 'API', norenordno: orderNo })

/** Available cash from Limits: cash + today's pay in + collateral - margin used. */
export async function flattradeFunds(login?: Record<string, string>): Promise<number> {
  const r = await flattradeCall<Record<string, string>>('Limits', {}, { login })
  const n = (k: string) => Number(r[k]) || 0
  return n('cash') + n('payin') + n('collateral') - n('marginused')
}

// ---- market data ----

const IST = 19800
const DAY = 86400
const MINUTES = [1, 3, 5, 10, 15, 30, 60, 120, 240]

export function flattradeStep(sec: number): number {
  if (sec % DAY === 0) return DAY
  let best = 60
  for (const m of MINUTES) if (m * 60 <= sec && sec % (m * 60) === 0) best = m * 60
  return best
}

const parts = (symbol: string) => {
  const [exch, tsym, token] = symbol.split(':')
  if (!token) throw new Error('Pick the Flattrade symbol from the search')
  return { exch, tsym, token }
}

interface Candle {
  stat?: string
  ssboe?: string
  time?: string
  into?: string
  inth?: string
  intl?: string
  intc?: string
  intv?: string
}

/** One candle row; EODChartData sends each row as a JSON string. 'time' is IST 'DD-MM-YYYY HH:MM:SS'. */
export function flattradeBar(row: unknown): Bar | null {
  const c = (typeof row === 'string' ? JSON.parse(row) : row) as Candle
  let t = Number(c.ssboe)
  if (!t) {
    const m = /^(\d\d)-(\d\d)-(\d{4}) (\d\d):(\d\d):(\d\d)/.exec(c.time ?? '')
    if (!m) return null
    t = Date.UTC(+m[3], +m[2] - 1, +m[1], +m[4], +m[5], +m[6]) / 1000 - IST
  }
  return toBar(t, Number(c.into), Number(c.inth), Number(c.intl), Number(c.intc), Number(c.intv))
}

async function fetchBars(r: FetchRange): Promise<Bar[]> {
  const { exch, tsym, token } = parts(r.symbol)
  const step = flattradeStep(r.interval ?? 60)
  const span = step === DAY ? 1000 * DAY : Math.min(step / 60, 30) * 20 * DAY
  const end = Math.min(r.to, Math.floor(Date.now() / 1000))
  const spans: Array<[number, number]> = []
  for (let s = r.from; s < end; s += span) spans.push([s, Math.min(end, s + span)])
  // newest window first, so a failure keeps an unbroken run up to the newest bar
  if (r.partial) spans.reverse()
  const bars: Bar[] = []
  for (const [from, to] of spans) {
    let rows: unknown[]
    try {
      rows =
        step === DAY
          ? await flattradeCall<unknown[]>(
              'EODChartData',
              {
                sym: exch + ':' + encodeURIComponent(tsym),
                from: String(Math.floor(from)),
                to: String(Math.ceil(to))
              },
              { signal: r.signal }
            )
          : await flattradeCall<unknown[]>(
              'TPSeries',
              {
                exch,
                token,
                st: String(Math.floor(from)),
                et: String(Math.ceil(to)),
                intrv: String(step / 60)
              },
              { signal: r.signal }
            )
    } catch (e) {
      if (!r.partial || bars.length === 0 || r.signal?.aborted) throw e
      break
    }
    // nothing in a window wider than any market closure: no older data exists
    if (!rows.length && to - from >= 10 * DAY) {
      r.onEnd?.('start')
      if (r.partial) break
    }
    for (const row of rows) {
      const b = flattradeBar(row)
      if (b) bars.push(b)
    }
    r.onProgress?.(bars.length)
  }
  bars.sort((a, b) => a.time - b.time)
  return finalize(bars, 0).bars
}

/** Session hours by exchange (Mon-Fri, IST); holidays are not known. */
function sessionOpen(exch: string): boolean {
  const d = new Date((Math.floor(Date.now() / 1000) + IST) * 1000)
  const day = d.getUTCDay()
  const m = d.getUTCHours() * 60 + d.getUTCMinutes()
  if (day < 1 || day > 5 || m < 540) return false
  if (exch === 'MCX') return m < 1410
  if (exch === 'CDS') return m < 1020
  return m >= 555 && m < 930
}

interface Hit {
  exch: string
  token: string
  tsym: string
  instname?: string
  cname?: string
}

export async function flattradeSearch(
  query: string,
  signal?: AbortSignal
): Promise<ProviderSymbol[]> {
  const term = query.trim()
  if (!term) return []
  const lists = await Promise.all(
    ['NSE', 'BSE', 'NFO', 'MCX'].map((exch) =>
      flattradeCall<{ values?: Hit[] }>(
        'SearchScrip',
        { exch, stext: encodeURIComponent(term) },
        { signal }
      ).then(
        (r) => (r.values ?? []).slice(0, 15),
        () => []
      )
    )
  )
  return lists.flat().map((h) => ({
    id: h.exch + ':' + h.tsym + ':' + h.token,
    label: h.tsym.replace(/-EQ$/, ''),
    name: h.cname,
    exchange: h.exch,
    type: /^FUT/.test(h.instname ?? '')
      ? 'FUTURE'
      : /^OPT/.test(h.instname ?? '')
        ? 'OPTION'
        : /IND/.test(h.instname ?? '')
          ? 'INDEX'
          : 'EQUITY'
  }))
}

// ---- live feed (one socket for prices and order updates) ----

type Tick = { price: number; time: number }
const subs = new Map<string, Set<(t: Tick) => void>>()
const stateFns = new Set<(up: boolean) => void>()
const orderFns = new Set<() => void>()
let users = 0
let closeHub: (() => void) | null = null
let socket: WebSocket | null = null
let ready = false
let beat: ReturnType<typeof setInterval> | undefined

function emit(msg: Record<string, unknown>): void {
  if (socket && ready && socket.readyState === 1) socket.send(JSON.stringify(msg))
}

function hubMessage(data: string | ArrayBuffer): boolean {
  const m = JSON.parse(String(data)) as Record<string, string>
  if (m.t === 'ak' || m.t === 'ck') {
    ready = String(m.s).toUpperCase() === 'OK'
    if (!ready) return false
    if (subs.size) emit({ t: 't', k: [...subs.keys()].join('#') })
    if (orderFns.size) emit({ t: 'o', actid: flattradeAccount()?.actid })
    for (const fn of [...stateFns]) fn(true)
    return true
  }
  if (m.t === 'om') {
    for (const fn of [...orderFns]) fn()
    return true
  }
  if ((m.t !== 'tk' && m.t !== 'tf') || !(Number(m.lp) > 0)) return false
  const tick = { price: Number(m.lp), time: Number(m.ft) || Math.floor(Date.now() / 1000) }
  for (const fn of [...(subs.get(m.e + '|' + m.tk) ?? [])]) fn(tick)
  return true
}

function retain(): () => void {
  users++
  if (!closeHub) {
    beat = setInterval(() => emit({ t: 'h' }), 30000)
    closeHub = openSocket({
      url: () => wsTarget('flattrade', ''),
      hello: (s) => {
        socket = s
        ready = false
        const a = flattradeAccount()
        s.send(
          JSON.stringify({
            t: 'a',
            uid: a?.uid,
            actid: a?.actid,
            accesstoken: getCredential('flattrade'),
            source: 'API'
          })
        )
      },
      message: hubMessage,
      onState: (up) => {
        if (up) return
        ready = false
        for (const fn of [...stateFns]) fn(false)
      }
    })
  }
  return () => {
    if (--users > 0 || !closeHub) return
    clearInterval(beat)
    const close = closeHub
    closeHub = null
    socket = null
    ready = false
    close()
  }
}

/** Calls fn whenever an order of the account changes; returns the unsubscribe function. */
export function onFlattradeOrder(fn: () => void): () => void {
  if (!hasCredential('flattrade')) return () => undefined
  // own wrapper: two subscribers passing the same function stay two entries
  const own = () => fn()
  orderFns.add(own)
  const release = retain()
  emit({ t: 'o', actid: flattradeAccount()?.actid })
  return () => {
    orderFns.delete(own)
    release()
  }
}

function openLive(
  symbol: string,
  onUpdate: (u: LiveUpdate) => void,
  onState: (up: boolean) => void
): () => void {
  const { exch, token } = parts(symbol)
  const key = exch + '|' + token
  const fn = (t: Tick) => onUpdate(t)
  let set = subs.get(key)
  if (!set) subs.set(key, (set = new Set()))
  set.add(fn)
  stateFns.add(onState)
  const release = retain()
  if (ready) {
    onState(true)
    emit({ t: 't', k: key })
  }
  let dead = false
  return () => {
    if (dead) return
    dead = true
    const s = subs.get(key)
    s?.delete(fn)
    if (s && s.size === 0) {
      subs.delete(key)
      emit({ t: 'u', k: key })
    }
    stateFns.delete(onState)
    release()
    onState(false)
  }
}

const quoteOf = (symbol: string, signal?: AbortSignal) => {
  const { exch, token } = parts(symbol)
  return flattradeCall<Record<string, string>>('GetQuotes', { exch, token }, { signal })
}

export const flattrade: DataProvider = {
  id: 'flattrade',
  name: 'Flattrade',
  symbols: [],
  labelOf: (s) => (s.split(':')[1] ?? s).replace(/-EQ$/, ''),
  fetchBars,
  nativeInterval: flattradeStep,
  quotes: async (symbols, signal) => {
    const out: Record<string, Quote> = {}
    if (!hasCredential('flattrade')) return out
    await Promise.all(
      symbols.map(async (s) => {
        try {
          const q = await quoteOf(s, signal)
          const price = Number(q.lp)
          const close = Number(q.c)
          if (price > 0)
            out[s] = { price, changePct: close > 0 ? ((price - close) / close) * 100 : 0 }
        } catch {
          // no price for this one
        }
      })
    )
    return out
  },
  info: async (s) => {
    const { exch, token } = parts(s)
    const base = { exchange: exch, open: sessionOpen(exch) }
    if (!hasCredential('flattrade')) return base
    const n = (v: unknown) => (Number(v) > 0 ? Number(v) : undefined)
    try {
      const [i, q] = await Promise.all([
        flattradeCall<Record<string, string>>('GetSecurityInfo', { exch, token }),
        quoteOf(s)
      ])
      return {
        ...base,
        tickSize: n(i.ti),
        lotSize: n(i.ls),
        freezeQty: n(i.frzqty),
        minPrice: n(q.lc),
        maxPrice: n(q.uc)
      }
    } catch {
      return base
    }
  },
  live: { kind: 'ticks', open: (s, _step, onUpdate, onState) => openLive(s, onUpdate, onState) },
  search: async (query, signal) =>
    hasCredential('flattrade') ? flattradeSearch(query, signal) : []
}

registerBroker({
  id: 'flattrade',
  name: 'Flattrade',
  slots: ['flattrade', ACCOUNT_KEY],
  exits: false,
  usable: () => hasCredential('flattrade'),
  isFullLogin: () => true,
  ident: () => flattradeAccount()?.uid ?? '',
  holderName: () => undefined,
  funds: flattradeFunds
})
