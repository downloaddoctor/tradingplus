import { apiFetch } from '@tradingplus/data-adapters'
import { readXlsx } from './xlsxLite'

export interface Order {
  id: string
  sym: string
  side: 'BUY' | 'SELL'
  qty: number
  price: number
  // wall-clock seconds (UTC) after converting from ORDER_TZ
  time: number
  // set by splits.ts adjustOrders: qty/price above are split-adjusted, orig holds the broker values
  f?: number
  orig?: { qty: number; price: number }
  // report it came from (ordersStore reports)
  src?: string
  // closed by hand from the portfolio panel at a price the user chose
  manual?: boolean
  // broker order number of a live execution
  ordno?: string
}

// account holder, from the lines above the report's table
export interface Account {
  broker: string
  name?: string
  ucc?: string
  pan?: string
}

export interface OrdersParse {
  account: Account
  orders: Order[]
  skipped: number
  warnings: string[]
}

// broker exports carry local exchange time without a zone; IST = UTC+5:30
export const ORDER_TZ = 19800

export const symKey = (s: string): string =>
  s
    .toUpperCase()
    .replace(/\.(NS|BO)$/, '')
    .replace(/[-_/]?(USDT|USD)$/, '')

const norm = (v: unknown) =>
  String(v ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

const ALIASES = {
  sym: ['symbol', 'ticker', 'scrip', 'instrument', 'stock name', 'company'],
  side: ['type', 'side', 'buy/sell', 'trade type', 'transaction type'],
  qty: ['quantity', 'qty'],
  value: ['value', 'amount', 'trade value'],
  price: ['price', 'avg price', 'average price', 'trade price', 'rate'],
  date: [
    'execution date and time',
    'date',
    'datetime',
    'trade date',
    'time',
    'order execution time',
    'execution time'
  ],
  status: ['order status', 'status'],
  id: ['exchange order id', 'order id', 'trade id', 'trade num'],
  // Upstox trade report: time of day in its own column, and a BSE scrip code instead of a symbol
  clock: ['trade time'],
  code: ['scrip code'],
  segment: ['segment']
} as const
type Key = keyof typeof ALIASES

function csvRows(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cur = ''
  let q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cur += '"'
          i++
        } else q = false
      } else cur += c
    } else if (c === '"') q = true
    else if (c === ',' || c === '\t' || c === ';') {
      row.push(cur)
      cur = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cur)
      cur = ''
      rows.push(row)
      row = []
    } else cur += c
  }
  if (cur !== '' || row.length) {
    row.push(cur)
    rows.push(row)
  }
  return rows
}

function utc(y: number, mo: number, d: number, h: number, mi: number, s: number): number {
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) return NaN
  const ms = Date.UTC(y, mo - 1, d, h, mi, s)
  const c = new Date(ms)
  return c.getUTCMonth() === mo - 1 && c.getUTCDate() === d ? ms : NaN
}

// time of day in ms, from 'HH:MM:SS' or an Excel day fraction
function parseClock(v: unknown): number {
  if (typeof v === 'number') return Math.round((v % 1) * 86400) * 1000
  const m = String(v ?? '')
    .trim()
    .match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/)
  return m ? (+m[1] * 3600 + +m[2] * 60 + +(m[3] ?? 0)) * 1000 : NaN
}

// returns epoch ms of the naive wall-clock time
function parseDate(v: unknown): number {
  if (typeof v === 'number')
    return v > 20000 && v < 80000 ? Math.round((v - 25569) * 86400000) : NaN
  const s = String(v ?? '').trim()
  let m = s.match(
    /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([AaPp])\.?[Mm]?\.?)?)?\s*$/
  )
  if (m) {
    let h = m[4] ? parseInt(m[4], 10) : 0
    if (m[7]) {
      if (h < 1 || h > 12) return NaN
      h = (h % 12) + (m[7].toLowerCase() === 'p' ? 12 : 0)
    }
    return utc(+m[3], +m[2], +m[1], h, m[5] ? +m[5] : 0, m[6] ? +m[6] : 0)
  }
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/)
  if (m) return utc(+m[1], +m[2], +m[3], m[4] ? +m[4] : 0, m[5] ? +m[5] : 0, m[6] ? +m[6] : 0)
  return NaN
}

const toNum = (v: unknown): number => {
  if (typeof v === 'number') return v
  const s = String(v ?? '').replace(/[,\s\u20B9$]/g, '')
  return s === '' ? NaN : Number(s)
}

// codes collects the scrip code of each order that still needs its trading symbol
function rowsToOrders(rows: unknown[][], codes = new Map<Order, string>()): OrdersParse {
  let hi = -1
  const col = {} as Record<Key, number>
  for (let i = 0; i < Math.min(rows.length, 40) && hi < 0; i++) {
    const cells = rows[i].map(norm)
    const m = {} as Record<Key, number>
    ;(Object.keys(ALIASES) as Key[]).forEach((k) => {
      let at = -1
      for (const a of ALIASES[k]) {
        at = cells.indexOf(a)
        if (at >= 0) break
      }
      m[k] = at
    })
    if (m.sym >= 0 && m.side >= 0 && m.qty >= 0 && m.date >= 0 && (m.price >= 0 || m.value >= 0)) {
      Object.assign(col, m)
      hi = i
    }
  }
  if (hi < 0)
    throw new Error('No header row found (need symbol, type, quantity, price or value, date)')
  const account: Account = { broker: col.code >= 0 ? 'Upstox' : 'Other' }
  for (const r of rows.slice(0, hi)) {
    const at = r.findIndex((c) => String(c ?? '').trim() !== '')
    // Groww writes the UCC as 'Unique Client Code'
    const label = norm(r[at])
    if (label === 'unique client code') account.broker = 'Groww'
    const key = label === 'unique client code' ? 'ucc' : label
    if (key !== 'name' && key !== 'ucc' && key !== 'pan') continue
    const v = r.slice(at + 1).find((c) => String(c ?? '').trim() !== '')
    if (v !== undefined) account[key] = String(v).trim()
  }
  const orders: Order[] = []
  const seen = new Set<string>()
  let skipped = 0
  for (let i = hi + 1; i < rows.length; i++) {
    const r = rows[i]
    if (r.join('').trim() === '') continue
    if (col.status >= 0) {
      const st = norm(r[col.status])
      if (st !== 'executed' && st !== 'complete' && st !== 'completed' && st !== 'filled') {
        skipped++
        continue
      }
    }
    // only equity has a symbol the charts know
    if (col.code >= 0 && col.segment >= 0 && norm(r[col.segment]) !== 'eq') {
      skipped++
      continue
    }
    const sd = norm(r[col.side])
    const side = sd.startsWith('b') ? 'BUY' : sd.startsWith('s') ? 'SELL' : null
    const qty = toNum(r[col.qty])
    let price = col.price >= 0 ? toNum(r[col.price]) : NaN
    if (!(price > 0) && col.value >= 0) price = toNum(r[col.value]) / qty
    const ms = parseDate(r[col.date]) + (col.clock >= 0 ? parseClock(r[col.clock]) : 0)
    const sym = String(r[col.sym] ?? '').trim()
    if (!side || !(qty > 0) || !(price > 0) || isNaN(ms) || !sym) {
      skipped++
      continue
    }
    const time = Math.floor(ms / 1000) - ORDER_TZ
    const oid = col.id >= 0 ? String(r[col.id] ?? '').trim() : ''
    const code = col.code >= 0 ? String(r[col.code] ?? '').trim() : ''
    // Upstox trade numbers are not unique on their own
    const id = code
      ? [code, oid, time, side, qty, price].join('|')
      : oid || [symKey(sym), time, side, qty, price].join('|')
    if (seen.has(id)) {
      skipped++
      continue
    }
    seen.add(id)
    const order: Order = { id, sym: symKey(sym), side, qty, price, time }
    orders.push(order)
    if (code) codes.set(order, code)
  }
  orders.sort((a, b) => a.time - b.time)
  return { orders, skipped, warnings: [], account }
}

interface Listed {
  segment: string
  isin?: string
  exchange_token: string
  trading_symbol: string
}

// Upstox's public symbol list of one exchange (no login needed; no CORS headers, so it goes through the proxy)
async function listed(exchange: 'NSE' | 'BSE'): Promise<Listed[]> {
  const res = await apiFetch(
    'upstox',
    'https://assets.upstox.com/market-quote/instruments/exchange/' + exchange + '.json.gz',
    undefined,
    { auth: false }
  )
  if (!res.ok || !res.body) throw new Error('Could not download the Upstox symbol list')
  return new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).json()
}

// BSE scrip code -> ISIN -> NSE symbol, or the BSE symbol for stocks not on NSE
async function resolveCodes(out: OrdersParse, codes: Map<Order, string>): Promise<OrdersParse> {
  if (codes.size === 0) return out
  const [nse, bse] = await Promise.all([listed('NSE'), listed('BSE')])
  const onNse = new Map(
    nse.filter((x) => x.segment === 'NSE_EQ').map((x) => [x.isin, x.trading_symbol])
  )
  const byCode = new Map(
    bse.filter((x) => x.segment === 'BSE_EQ').map((x) => [x.exchange_token, x])
  )
  const unknown = new Set<string>()
  for (const [order, code] of codes) {
    const x = byCode.get(code)
    if (x) order.sym = symKey(onNse.get(x.isin) ?? x.trading_symbol)
    else unknown.add(order.sym)
  }
  if (unknown.size)
    out.warnings.push('No symbol found, kept by company name: ' + [...unknown].join(', '))
  return out
}

async function readRows(file: File): Promise<unknown[][]> {
  const name = file.name.toLowerCase()
  if (name.endsWith('.xlsx')) return readXlsx(await file.arrayBuffer())
  if (name.endsWith('.csv') || name.endsWith('.txt') || name.endsWith('.tsv'))
    return csvRows(await file.text())
  throw new Error('Use .xlsx or .csv (re-save .xls as .xlsx)')
}

export async function parseOrdersFile(file: File): Promise<OrdersParse> {
  const codes = new Map<Order, string>()
  return resolveCodes(rowsToOrders(await readRows(file), codes), codes)
}
