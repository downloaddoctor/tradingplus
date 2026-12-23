import { firePriceToast } from '../alerts/toastEvents'
import type { OrderKind, ToastChange } from '../alerts/toastEvents'
import type { Side } from './paperEngine'

const FIELDS = [
  ['price', 'PRICE'],
  ['qty', 'QTY'],
  ['sl', 'SL'],
  ['tp', 'TP']
] as const

type Values = Partial<Record<(typeof FIELDS)[number][0], number | undefined>>

/** The fields a modify changed, in toast order. Empty when nothing differs. */
export function changeRows(before: Values, after: Values): ToastChange[] {
  return FIELDS.filter(([k]) => before[k] !== after[k]).map(([k, label]) => ({
    label,
    from: before[k],
    to: after[k]
  }))
}

/** Plain text of the same rows, for the alert log: 'price 179.7 → 179.45 · qty 1 → 2'. */
export function changeText(before: Values, after: Values): string {
  return changeRows(before, after)
    .map((r) => r.label + ' ' + (r.from ?? 'not set') + ' → ' + (r.to ?? 'removed'))
    .join(' · ')
}

/** Order events go through the shared alert toasts (and their log), with an icon per kind.
 *  Pass before + after on a modify and the card lists each changed field as old → new. */
export function tradeToast(t: {
  kind: OrderKind
  // ends with 'on' / 'for' / 'to': the symbol is shown in the toast header instead
  title: string
  symbol: string
  side?: Side
  detail?: string
  before?: Values
  after?: Values
}): void {
  const title = t.title.replace(/ (on|for|to)$/, '')
  const side = t.side ? (t.side === 'BUY' ? 'Buy' : 'Sell') : ''
  const changes = t.before && t.after ? changeRows(t.before, t.after) : []
  const text = t.before && t.after ? changeText(t.before, t.after) : ''
  const rest = [side, t.detail, text].filter(Boolean).join(' · ')
  firePriceToast(rest ? title + ' · ' + rest : title, t.symbol, t.kind, {
    head: title,
    side: t.side,
    detail: t.detail,
    changes: changes.length ? changes : undefined
  })
}
