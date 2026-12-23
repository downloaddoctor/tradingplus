import { apiJson, getCredential, registerApi, setCredential } from '../../api'
import type { ApiEndpoint } from '../../api'
import { hasCredential } from '../../api'
import { registerBroker } from '../registry'
import { fetchNaviaBars, istOpen, naviaSnapshot, naviaStep, openNaviaLive } from './market'
import type { DataProvider, Quote } from '../../providers/types'

// Navia broker API (Postman collection 'API Collection' + https://api.navia.co.in/). Every call is
// POST <base>/?Activity=<Name> with a JSON body and headers Module and Source. AuthToken is 'DEFAULT' before login and
// the session token (susertoken) after it: the 'DEFAULT' fallback is an api header, the stored credential overrides it.
// The collection has account, order and market-watch calls only; candles and live prices come from the web client hosts
// (brokers/navia/market.ts), and the `navia` DataProvider at the end of this file ties them together.
// Only the session token is stored (setCredential('navia', token)), never uid, password or OTP.
const ACTIVITIES = [
  'SendOTP',
  'Login',
  'CheckLogin',
  'Holdings',
  'OrderBook',
  'PositionBook',
  'TradeBook',
  'GetOrderMargin',
  'PlaceOrder',
  'ProductConversion',
  'ModifyOrder',
  'CancelOrder',
  'Limits',
  'ActivityOrderBook',
  'GetLastOrderStatus',
  'GetLastAMOOrderStatus',
  'SingleOrdHist',
  'GetSecurityInfo',
  'GetMTFBasket',
  'GetAPIKeys',
  'CreateAPIKey',
  'GetMarketWatchNames',
  'GetMarketWatchSymbolList',
  'CreateMarketWatch',
  'DeleteMarketWatch',
  'AddMarketWatchSymbols',
  'DeleteMarketWatchSymbol',
  'GetUserInfo',
  'Logout'
]
// calls made before a session exists never send the stored token
const PRE_LOGIN = new Set(['SendOTP', 'Login'])

// per the collection these use Module: DEFAULT (the api header); every other activity uses OrderService
const DEFAULT_MODULE = new Set(['SendOTP', 'Login', 'GetUserInfo', 'Logout'])

const endpoints: Record<string, ApiEndpoint> = {}
for (const a of ACTIVITIES) {
  endpoints[a] = {
    method: 'POST',
    path: '/?Activity=' + a,
    auth: PRE_LOGIN.has(a) ? false : undefined,
    headers: DEFAULT_MODULE.has(a) ? undefined : { module: 'OrderService' }
  }
}

// symbol search of the web client (other host, no token needed): POST form term, reply = array of hits
endpoints.search = {
  method: 'POST',
  host: 'web',
  path: '/turbotrader_api_core/api/search.php?site=rocket&Source=WEB',
  auth: false,
  headers: { 'x-requested-with': 'XMLHttpRequest' },
  body: 'form'
}

registerApi({
  id: 'navia',
  base: 'https://naviaapt.navia.co.in:9003',
  bases: { web: 'https://web.navia.co.in' },
  ws: 'wss://broadcast.navia.co.in:1805',
  auth: { type: 'header', name: 'AuthToken' },
  headers: { module: 'DEFAULT', source: 'WEB', authtoken: 'DEFAULT' },
  endpoints,
  name: 'Navia',
  // reply of a dead session: Status 'Failed', StatusCode 7, Message 'Authentication Failed'
  expired: (_status, body) => {
    const r = body as { Status?: string; StatusCode?: unknown; Message?: string } | null
    return (
      r?.Status === 'Failed' &&
      (Number(r.StatusCode) === 7 || /authentication failed/i.test(r.Message ?? ''))
    )
  },
  connect: {
    steps: [
      {
        title: 'Sign in',
        hint: 'Navia sends a one-time code to your registered mobile and email. With an authenticator app (TOTP), fill its code below and log in directly.',
        fields: [
          { name: 'uid', label: 'Client code' },
          { name: 'pwd', label: 'Password', type: 'password' },
          {
            name: 'totp',
            label: 'Authenticator code (TOTP, optional)',
            type: 'otp',
            optional: true
          },
          { name: 'apikey', label: 'API key (optional)', type: 'password', optional: true }
        ],
        submit: 'Continue',
        run: async (v) => {
          // left empty = keep the key stored earlier
          const key = v.apikey?.trim()
          if (key) naviaSetApiKey(key)
          const totp = v.totp?.trim()
          // TOTP: the authenticator code goes in the same Login call as the SMS/email OTP, no SendOTP needed
          if (totp) {
            await naviaLogin(v.uid, v.pwd, totp)
            return ''
          }
          return naviaSendOtp(v.uid, v.pwd)
        },
        skipRest: (v) => !!v.totp?.trim()
      },
      {
        title: 'Enter the OTP',
        fields: [{ name: 'otp', label: 'OTP (SMS/email, or authenticator code)', type: 'otp' }],
        submit: 'Log in',
        run: (v) => naviaLogin(v.uid, v.pwd, v.otp)
      }
    ],
    disconnect: naviaLogout
  }
})

interface NaviaReply {
  Status?: string
  Message?: string
  ResponceDataObject?: {
    susertoken?: string
    uid?: string
    uname?: string
    Clients?: string[]
  } | null
}

/** Calls any Navia activity by name (see ACTIVITIES), e.g. naviaCall('Holdings', { uid, actid }). */
export async function naviaCall<T = NaviaReply>(
  activity: string,
  body: Record<string, unknown> = {},
  quiet = false
): Promise<T> {
  // every call except SendOTP sends an APIKey header in the collection; set it once with naviaSetApiKey
  const key = activity === 'SendOTP' ? null : getCredential(API_KEY)
  return apiJson<T>('navia', activity, {
    body,
    headers: key ? { apikey: key } : undefined,
    quiet
  })
}

const API_KEY = 'navia:apikey'

/** Stores (or with null clears) the APIKey header value used by Navia calls. Plain text in localStorage. */
export function naviaSetApiKey(key: string | null): void {
  setCredential(API_KEY, key)
}

export interface NaviaOrder {
  uid: string
  actid: string
  exch: string
  tsym: string
  qty: number | string
  trantype: 'Buy' | 'Sell'
  prc: number | string
  prd: string
  prctyp: string
  [k: string]: unknown
}

// Fields below were taken from the collection's PlaceOrder example; the defaults are the example's values.
export function naviaPlaceOrder(o: NaviaOrder) {
  return naviaCall('PlaceOrder', {
    norenordno: '0',
    segment: 'CUR',
    trgprc: '0',
    dscqty: 0,
    mkt_protection: '0',
    ret: 'DAY',
    remarks: '',
    ordersource: 'Web',
    bpprc: '0',
    blprc: '0',
    trailprc: '0',
    cl_ord_id: '',
    ext_remarks: '',
    tsym2: '',
    trantype2: '',
    qty2: '0',
    prc2: '0',
    tsym3: '0',
    trantype3: '',
    qty3: '0',
    prc3: '0',
    algo_id: '0',
    naic_code: '0',
    snonum: '0',
    filshares: '0',
    rorgqty: '0',
    orgtrgprc: '0',
    ...o
  })
}

export function naviaOrderMargin(o: NaviaOrder) {
  return naviaCall('GetOrderMargin', {
    ordno: '0',
    trgprc: '0',
    dscqty: '0',
    ordersource: 'Web',
    blprc: '0',
    filshares: '0',
    rorgqty: '0',
    orgtrgprc: '0',
    snonum: '0',
    ...o
  })
}

export interface NaviaAccount {
  uid: string
  actid: string
}

export interface NaviaOrderRef extends NaviaAccount {
  ordno: string
  cl_ord_id: string
}

export interface NaviaModifyOrder extends NaviaOrder, NaviaOrderRef {
  segment: string
}

export interface NaviaConversion extends NaviaAccount {
  exch: string
  token: string
  tsym: string
  qty: number | string
  prd: string
  prevprd: string
  trantype: 'Buy' | 'Sell'
  postype: string
}

export const naviaCheckLogin = () => naviaCall('CheckLogin')
export const naviaUserInfo = (actid: string) => naviaCall('GetUserInfo', { actid })
export const naviaHoldings = ({ uid, actid }: NaviaAccount) => naviaCall('Holdings', { uid, actid })
export const naviaOrderBook = ({ uid, actid }: NaviaAccount) =>
  naviaCall('OrderBook', { uid, actid, status: 'order' })
export const naviaPositionBook = ({ uid, actid }: NaviaAccount) =>
  naviaCall('PositionBook', { uid, actid, prd: '' })
export const naviaTradeBook = ({ uid, actid }: NaviaAccount) =>
  naviaCall('TradeBook', { uid, actid, prd: '' })

// seen in the web client HAR (temp/navia-api-doc): funds, order book with activity, last order status, order history, symbol details
export const naviaLimits = ({ uid, actid }: NaviaAccount) => naviaCall('Limits', { uid, actid })
export const naviaActivityOrderBook = ({ uid, actid }: NaviaAccount) =>
  naviaCall('ActivityOrderBook', { uid, actid, prd: '', status: 'ALL' })
export const naviaLastOrderStatus = ({ uid, actid }: NaviaAccount) =>
  naviaCall('GetLastOrderStatus', { uid, actid, prd: '', status: 'ORDER' })
export const naviaLastAmoOrderStatus = ({ uid, actid }: NaviaAccount) =>
  naviaCall('GetLastAMOOrderStatus', { uid, actid, prd: '', status: 'AMO' })
export const naviaOrderHistory = ({ uid, actid, ordno }: NaviaAccount & { ordno: string }) =>
  naviaCall('SingleOrdHist', { uid, actid, ordno })
/** exch e.g. 'NSE' or 'BSE', token the exchange token, e.g. { exch: 'BSE', token: '542649' }. */
export const naviaSecurityInfo = (exch: string, token: string) =>
  naviaCall('GetSecurityInfo', { exch, token })
export const naviaMtfBasket = () => naviaCall('GetMTFBasket')

export const naviaModifyOrder = (o: NaviaModifyOrder) =>
  naviaCall('ModifyOrder', {
    trgprc: '0',
    dscqty: 0,
    ret: '',
    mkt_protection: '0',
    bpprc: '0',
    blprc: '0',
    trailprc: '0',
    ext_remarks: '',
    orderactivity: 2,
    ordersource: 'Web',
    ...o
  })
// The web client HAR (limit order, then cancel) sends the client order id (cl_ord_id, e.g. '100498651') in BOTH ordno and
// cl_ord_id; the exchange number of the order book ('1000000031369491') is not what CancelOrder takes.
export const naviaCancelOrder = ({ uid, actid, ordno, cl_ord_id }: NaviaOrderRef) =>
  naviaCall('CancelOrder', {
    uid,
    actid,
    ordno: cl_ord_id || ordno,
    cl_ord_id: cl_ord_id || ordno,
    ext_remarks: 'remarks'
  })
export const naviaConvertProduct = (c: NaviaConversion) =>
  naviaCall('ProductConversion', { ordersource: 'WEB', ...c })

export const naviaWatchlists = () => naviaCall('GetMarketWatchNames')
export const naviaWatchlistSymbols = (uid: string, wlid: string) =>
  naviaCall('GetMarketWatchSymbolList', { uid, wlid: [wlid] })
export const naviaCreateWatchlist = (name: string) =>
  naviaCall('CreateMarketWatch', { MarketWatchName: name })
export const naviaDeleteWatchlist = (id: string) =>
  naviaCall('DeleteMarketWatch', { MarketWatchId: id, IsDeleted: 1 })
/** scrips is 'EXCHANGE|token', e.g. 'NSE|5900'. */
export const naviaAddWatchlistSymbol = (wlid: string, scrips: string) =>
  naviaCall('AddMarketWatchSymbols', { wlid, scrips })
export const naviaDeleteWatchlistSymbol = (wlid: string, scrips: string) =>
  naviaCall('DeleteMarketWatchSymbol', { wlid, scrips })

/** Step 1 of the login: asks Navia to send an OTP to the client's registered mobile and email. */
export async function naviaSendOtp(uid: string, pwd: string): Promise<string> {
  const r = await naviaCall('SendOTP', { uid, pwd })
  if (r.Status !== 'OK') throw new Error(r.Message ?? 'SendOTP failed')
  return r.Message ?? ''
}

/** Step 2: logs in with the OTP and stores the session token for every later Navia call. */
export async function naviaLogin(uid: string, pwd: string, otp: string): Promise<void> {
  const r = await naviaCall('Login', { uid, pwd, otp })
  const d = r.ResponceDataObject
  const token = d?.susertoken
  if (r.Status !== 'OK' || !token) throw new Error(r.Message ?? 'Login failed')
  // account ids are not secrets; the HAR shows actid = the client code in Clients[0]
  setCredential(
    ACCOUNT_KEY,
    JSON.stringify({ uid: d?.uid ?? uid, actid: d?.Clients?.[0] ?? uid, name: d?.uname })
  )
  setCredential('navia', token)
}

const ACCOUNT_KEY = 'navia:account'

/** uid / actid of the logged-in client (stored by naviaLogin), or null before login. */
export function naviaAccount(): NaviaAccount | null {
  try {
    const a = JSON.parse(getCredential(ACCOUNT_KEY) ?? 'null') as NaviaAccount | null
    return a && a.uid && a.actid ? a : null
  } catch {
    return null
  }
}

/** Name of the logged-in client (uname of the Login reply), or undefined. Kept out of NaviaAccount, which is sent in request bodies. */
export function naviaName(): string | undefined {
  try {
    const a = JSON.parse(getCredential(ACCOUNT_KEY) ?? 'null') as { name?: string } | null
    return a?.name?.trim() || undefined
  } catch {
    return undefined
  }
}

// row shapes seen in the PositionBook / Limits replies of the web client HAR
export interface NaviaPosition {
  exch: string
  tsym: string
  token: number
  prd: string
  netqty: number
  netavgprc: number
  daybuyqty: number
  daysellqty: number
  daybuyavgprc: number
  daysellavgprc: number
  lp: number
  rpnl: number
  urmtom: number
  mult: number
  ls: number
  [k: string]: unknown
}

export interface NaviaFunds {
  available: number
  used: number
  remaining: number
}

interface Wrapped<K extends string, V> {
  Status?: string
  Message?: string
  ResponceDataObject?: { [P in K]?: V } | null
}

function unwrap<K extends string, V>(r: Wrapped<K, V>, key: K): V | [] {
  if (r.Status && r.Status.toUpperCase() !== 'OK') throw new Error(r.Message ?? 'Navia error')
  return r.ResponceDataObject?.[key] ?? []
}

/** Today's positions (net and intraday); netqty 0 = closed, its rpnl is the day's realized P&L. */
export async function naviaPositions(): Promise<NaviaPosition[]> {
  const a = naviaAccount()
  if (!a) throw new Error('Navia not logged in')
  const r = await naviaCall<Wrapped<'Positions', NaviaPosition[]>>('PositionBook', {
    ...a,
    prd: ''
  })
  return unwrap(r, 'Positions') as NaviaPosition[]
}

/** Cash margin of the client from the Limits reply (AllMargins[0]). */
export async function naviaFunds(login?: Record<string, string>): Promise<NaviaFunds> {
  // login = the saved credentials of an account that is not the logged in one
  const a = login
    ? (JSON.parse(login[ACCOUNT_KEY] ?? 'null') as NaviaAccount | null)
    : naviaAccount()
  if (!a) throw new Error('Navia not logged in')
  type Limits = Wrapped<'AllMargins', Array<Record<string, number>>>
  const body = { uid: a.uid, actid: a.actid }
  const r = login
    ? await apiJson<Limits>('navia', 'Limits', {
        body,
        headers: {
          authtoken: login.navia,
          ...(login[API_KEY] ? { apikey: login[API_KEY] } : {})
        },
        // a dead saved login must not log out the current one
        quiet: true
      })
    : await naviaCall<Limits>('Limits', body)
  const m = (unwrap(r, 'AllMargins') as Array<Record<string, number>>)[0] ?? {}
  return {
    available: m.Cash_Margin_Available ?? 0,
    used: m.UsedMargin ?? 0,
    remaining: m.ReamainingMargin ?? 0
  }
}

// NSE derivative row of the search (type NSEDER): id 'NFO:<label>:<token>', the candle and socket key is NSE_EQD_<token>
function naviaDerivative(h: NaviaHit) {
  const token = h.data?.NCNToken ?? 0
  if (h.type !== 'NSEDER' || !h.label || !(token > 0)) return null
  return {
    id: 'NFO:' + h.label + ':' + token,
    label: h.label,
    name: h.label,
    exchange: 'NFO',
    type: String(h.data?.NCNInstrumentName).startsWith('FUT') ? 'FUTURE' : 'OPTION'
  }
}

// The search reply carries no index rows; the web client names an index IND_<NAME>, which candles and the socket both take (only Nifty 50 is confirmed)
function naviaIndexHits(
  term: string
): Array<{ id: string; label: string; name?: string; exchange: string; type: string }> {
  const t = term.toLowerCase().replace(/\s+/g, ' ')
  if (t.length < 3 || !'nifty 50'.startsWith(t)) return []
  return [
    {
      id: 'IDX:NIFTY_50',
      label: 'NIFTY 50',
      name: 'Nifty 50 index',
      exchange: 'NSE',
      type: 'INDEX'
    }
  ]
}

interface NaviaHit {
  label?: string
  type?: string
  symtype?: string
  data?: {
    SCCompanyName?: string
    NSCToken?: number
    BSCScripCode?: number
    NCNToken?: number
    NCNInstrumentName?: string
  }
}

/** Navia symbol search, NSE equity only (what placeNavia can trade). id is the Navia trading symbol 'RVNL-EQ'. */
export async function naviaSearch(
  query: string,
  signal?: AbortSignal
): Promise<Array<{ id: string; label: string; name?: string; exchange: string; type: string }>> {
  const term = query.trim()
  if (!term) return []
  const hits = await apiJson<NaviaHit[]>('navia', 'search', {
    body: { term },
    signal,
    query: { ucc: naviaAccount()?.uid }
  })
  const out = naviaIndexHits(term)
  for (const h of Array.isArray(hits) ? hits : []) {
    // BSE equity: id 'BSE:<label>:<scrip code>', the candle and socket key is BSE_EQ_<scrip code>
    const der = naviaDerivative(h)
    if (der) {
      out.push(der)
      continue
    }
    const code = h.data?.BSCScripCode ?? 0
    if (h.type === 'BSE' && h.symtype === 'EQ' && h.label && code > 0) {
      out.push({
        id: 'BSE:' + h.label + ':' + code,
        label: h.label.replace(/-[A-Z]{1,2}$/, ''),
        name: h.data?.SCCompanyName,
        exchange: 'BSE',
        type: 'EQUITY'
      })
      continue
    }
    const m =
      h.type === 'NSE' && h.symtype === 'EQ' ? /^([A-Z0-9&_]+)-EQ$/.exec(h.label ?? '') : null
    if (m)
      out.push({
        id: m[1] + '-EQ' + (h.data?.NSCToken ? ':' + h.data.NSCToken : ''),
        label: m[1],
        name: h.data?.SCCompanyName,
        exchange: 'NSE',
        type: 'EQUITY'
      })
  }
  return out
}

// display name of a Navia id: 'RVNL-EQ:9552' -> 'RVNL', 'BSE:ADANIGREEN-A:541450' -> 'ADANIGREEN'
const naviaLabel = (s: string): string =>
  s.startsWith('IDX:')
    ? s.slice(4).replace(/_/g, ' ')
    : s.startsWith('NFO:')
      ? s.split(':')[1]
      : s.startsWith('BSE:')
        ? s.split(':')[1].replace(/-[A-Z]{1,2}$/, '')
        : s.replace(/-EQ(:\d+)?$/, '')

// Exchange token of a trading symbol ('RVNL-EQ' -> '9552'), read once from the search reply (data.NSCToken); the candle and
// socket hosts name a stock NSE_EQ_<token>
const tokens = new Map<string, Promise<string>>()
function naviaToken(sym: string): Promise<string> {
  // a search id carries its token ('RVNL-EQ:9552'): no lookup needed
  const own = /:(\d+)$/.exec(sym)
  const bse = /^BSE:.*:(\d+)$/.exec(sym)
  const nfo = /^NFO:.*:(\d+)$/.exec(sym)
  if (sym.startsWith('IDX:')) return Promise.resolve('IND_' + sym.slice(4))
  if (nfo) return Promise.resolve('NSE_EQD_' + nfo[1])
  if (bse) return Promise.resolve('BSE_EQ_' + bse[1])
  if (own) return Promise.resolve('NSE_EQ_' + own[1])
  let p = tokens.get(sym)
  if (!p) {
    p = apiJson<Array<{ label?: string; type?: string; data?: { NSCToken?: number } }>>(
      'navia',
      'search',
      { body: { term: sym.replace(/-EQ$/, '') }, query: { ucc: naviaAccount()?.uid } }
    ).then((hits) => {
      const h = (Array.isArray(hits) ? hits : []).find((x) => x.type === 'NSE' && x.label === sym)
      if (!h?.data?.NSCToken) throw new Error('Navia token not found for ' + sym)
      return 'NSE_EQ_' + h.data.NSCToken
    })
    tokens.set(sym, p)
    p.catch(() => tokens.delete(sym))
  }
  return p
}

// order limits from GetSecurityInfo (ti tick, ls lot, frzqty freeze quantity, lc / uc circuit prices); a field the reply
// does not carry stays unset
async function naviaLimitsOf(exch: string, token: string) {
  if (!hasCredential('navia')) return {}
  try {
    const r = (await naviaSecurityInfo(exch, token)) as unknown as Record<string, unknown>
    const d = (r.ResponceDataObject ?? r) as Record<string, unknown>
    const n = (v: unknown) => (Number(v) > 0 ? Number(v) : undefined)
    return {
      tickSize: n(d.ti),
      lotSize: n(d.ls),
      freezeQty: n(d.frzqty),
      minPrice: n(d.lc),
      maxPrice: n(d.uc)
    }
  } catch {
    return {}
  }
}

// Candles (napi.nscript.com) and live ticks (socket.io on broadcast.navia.co.in) are Navia's own (naviaMarket.ts), and so are quotes (one-shot socket snapshot), info (session hours) and search. Symbol id = Navia trading symbol ('RVNL-EQ').
export const navia: DataProvider = {
  id: 'navia',
  name: 'Navia (NSE stocks)',
  symbols: [],
  labelOf: naviaLabel,
  // 'RVNL-EQ:9552' is 'RVNL-EQ'; a BSE id needs its scrip code
  keyOf: (s) =>
    s.startsWith('BSE:') || s.startsWith('NFO:') || s.startsWith('IDX:')
      ? s
      : s.replace(/:\d+$/, ''),
  fetchBars: async (r) => fetchNaviaBars(await naviaToken(r.symbol), r),
  nativeInterval: naviaStep,
  quotes: async (symbols, signal) => {
    const keys = await Promise.all(symbols.map((s) => naviaToken(s).catch(() => '')))
    const q = await naviaSnapshot(keys.filter(Boolean), signal)
    const out: Record<string, Quote> = {}
    symbols.forEach((s, i) => {
      const x = q[keys[i]]
      if (x) out[s] = { price: x.price, changePct: x.changePct }
    })
    return out
  },
  info: async (s) => {
    // 'NSE_EQ_9552' -> exchange NSE, token 9552
    const key = await naviaToken(s)
    if (key.startsWith('IND_')) return { type: 'INDEX', exchange: 'NSE', open: istOpen() }
    const [ex, seg, token] = key.split('_')
    const exchange = seg === 'EQD' ? 'NFO' : ex
    return {
      type: seg === 'EQD' ? 'OPTION' : 'EQUITY',
      exchange,
      open: istOpen(),
      ...(await naviaLimitsOf(exchange, token))
    }
  },
  live: {
    kind: 'ticks',
    maxSockets: 3,
    open: (s, _step, onUpdate, onState) => openNaviaLive(() => naviaToken(s), onUpdate, onState)
  },
  // like every login-bound provider: nothing until connected
  search: async (query, signal) => (hasCredential('navia') ? naviaSearch(query, signal) : [])
}

registerBroker({
  id: 'navia',
  name: 'Navia',
  slots: ['navia', 'navia:account', 'navia:apikey'],
  exits: false,
  usable: () => hasCredential('navia'),
  isFullLogin: () => true,
  ident: () => naviaAccount()?.uid ?? '',
  holderName: naviaName,
  funds: (login) => naviaFunds(login).then((f) => f.available)
})

export async function naviaLogout(): Promise<void> {
  try {
    await naviaCall('Logout', {}, true)
  } finally {
    setCredential(ACCOUNT_KEY, null)
    setCredential('navia', null)
  }
}
