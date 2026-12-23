// THE builders of toast cards: every caller says what happened in domain terms, one fireToast call shows it.
// Logic modules (alerts, trading) import this, never the card view.

import { formatPrice } from '@tradingplus/chart-engine'
import { COND_LABELS } from './priceAlertMeta'
import type { AlertCond } from './priceAlertMeta'
import { fireToast } from './toastEvents'
import type { OrderKind, ToastChange } from './toastEvents'

type Side = 'BUY' | 'SELL'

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

/** Order events, with an icon per kind. Pass before + after on a modify and the card lists each changed field as old → new. */
export function tradeToast(t: {
  kind: OrderKind
  // ends with 'on' / 'for' / 'to': the symbol is shown in the toast header instead
  title: string
  symbol: string
  side?: Side
  detail?: string
  note?: string
  before?: Values
  after?: Values
}): void {
  const changes = t.before && t.after ? changeRows(t.before, t.after) : []
  fireToast({
    kind: t.kind,
    symbol: t.symbol,
    head: t.title.replace(/ (on|for|to)$/, ''),
    side: t.side,
    detail: t.detail,
    note: t.note,
    changes: changes.length ? changes : undefined
  })
}

/** Stop loss / target held by this app (not by the broker): its own amber card, so it reads apart from the broker's order toasts. */
export function heldToast(
  symbol: string,
  head: string,
  note: string,
  opts: { side?: Side; quiet?: boolean } = {}
): void {
  fireToast({ kind: 'held', symbol, head, side: opts.side, note, quiet: opts.quiet })
}

/** A refused order or close: the broker's reason is shown wrapped on the card, not cut to one line. */
export function rejectToast(symbol: string, why: unknown, side?: Side, detail?: string): void {
  tradeToast({
    kind: 'rejected',
    title: 'Order rejected',
    symbol,
    side,
    detail,
    note: why instanceof Error ? why.message : typeof why === 'string' ? why : 'Order failed'
  })
}

/** A met price alert: condition and price on the headline, a custom message wrapped under it. */
export function priceAlertToast(a: {
  symbol: string
  price: number
  cond?: AlertCond
  message?: string
}): void {
  const custom = a.message?.trim()
  fireToast({
    kind: 'alert',
    symbol: a.symbol,
    head: 'Price alert',
    detail: COND_LABELS[a.cond ?? 'cross'] + ' ' + formatPrice(a.price),
    note: custom || undefined
  })
}

/** A met script or indicator alert: the alert's own text is the note. */
export function scriptAlertToast(title: string, symbol: string): void {
  fireToast({ kind: 'alert', symbol, head: 'Script alert', note: title })
}

/** A neutral notice in the card design (split check result, background news). */
export function infoToast(symbol: string | undefined, head: string, note: string): void {
  fireToast({ kind: 'info', symbol, head, note })
}

/** A problem that is not a refused order (storage, data, a failed check). */
export function errorToast(symbol: string | undefined, head: string, note: string): void {
  fireToast({ kind: 'error', symbol, head, note })
}
