import { ORDER_TZ } from '../trading/tradingApi'
import { pnlColor, sideColor } from './uniform'

// Formatters and day grouping helpers of the orders panel (OrdersPanel.tsx); pure.
// '23:59' marks a trade whose report gives the date only
export const stamp = (t: number) => {
  // 0 = the broker gave no time
  if (!t) return ''
  const s = new Date((t + ORDER_TZ) * 1000).toISOString().replace('T', ' ').slice(0, 16)
  return s.endsWith('23:59') ? s.slice(0, 10) : s
}
export const r2 = (n: number) => Math.round(n * 100) / 100
export const qty = (n: number) => String(+Math.abs(n).toFixed(6))
export const num = (n: number) =>
  n.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: Math.abs(n) < 1 ? 8 : 2
  })
export const money = (n: number) => (n >= 0 ? '+' : '-') + num(Math.abs(r2(n)))
export const percent = (n: number) => (n >= 0 ? '+' : '') + r2(n) + '%'
export const tone = (n: number) => (n === 0 ? 'var(--color-muted)' : pnlColor(n))
export { sideColor }
export const sideName = (s: 'BUY' | 'SELL') => (s === 'BUY' ? 'Buy' : 'Sell')

const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
]
// calendar day of a trade in the report's time zone
export const dayKey = (t: number) => new Date((t + ORDER_TZ) * 1000).toISOString().slice(0, 10)
export const dayTitle = (key: string) => {
  if (key === dayKey(0)) return 'Date unknown'
  const now = Math.floor(Date.now() / 1000)
  const d = new Date(key + 'T00:00:00Z')
  const lead =
    key === dayKey(now) ? 'Today' : key === dayKey(now - 86400) ? 'Yesterday' : WEEK[d.getUTCDay()]
  const year = key.slice(0, 4) === dayKey(now).slice(0, 4) ? '' : ' ' + d.getUTCFullYear()
  return lead + ', ' + d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()] + year
}
