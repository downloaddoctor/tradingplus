import { firePriceToast } from '../alerts/toastEvents'
import type { OrderKind } from '../alerts/toastEvents'
import type { Side } from './paperEngine'

const FIELDS = [
  ['price', 'price'],
  ['qty', 'qty'],
  ['sl', 'SL'],
  ['tp', 'TP']
] as const

type Values = Partial<Record<(typeof FIELDS)[number][0], number | undefined>>

/** What a modify changed, like the closed history: 'price 179.7 → 179.45 · qty 1 → 2'. Empty when nothing differs. */
export function changeText(before: Values, after: Values): string {
  return FIELDS.filter(([k]) => before[k] !== after[k])
    .map(([k, label]) => label + ' ' + (before[k] ?? '-') + ' → ' + (after[k] ?? '-'))
    .join(' · ')
}

/** Order events go through the shared alert toasts (and their log), with an icon per kind. */
export function tradeToast(t: {
  kind: OrderKind
  // ends with 'on' / 'for' / 'to': the symbol is shown in the toast header instead
  title: string
  symbol: string
  side?: Side
  detail?: string
}): void {
  const title = t.title.replace(/ (on|for|to)$/, '')
  const side = t.side ? (t.side === 'BUY' ? 'Buy' : 'Sell') : ''
  const rest = [side, t.detail].filter(Boolean).join(' ')
  firePriceToast(rest ? title + ' · ' + rest : title, t.symbol, t.kind)
}
