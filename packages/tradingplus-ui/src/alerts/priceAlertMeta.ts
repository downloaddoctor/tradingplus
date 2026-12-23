import { formatPrice } from '@tradingplus/chart-engine'
import { instrumentLabel } from '@tradingplus/data-adapters'
import { firePriceToast } from './toastEvents'

export type AlertCond = 'cross' | 'up' | 'down' | 'gt' | 'lt'
export type AlertTrigger = 'once' | 'every'

export const COND_LIST: AlertCond[] = ['cross', 'up', 'down', 'gt', 'lt']

export const COND_LABELS: Record<AlertCond, string> = {
  cross: 'Crossing',
  up: 'Crossing Up',
  down: 'Crossing Down',
  gt: 'Greater Than',
  lt: 'Less Than'
}

/** Toast of a met price alert in the order-toast card design: condition and price on the headline, a custom message wrapped under it. */
export function priceAlertToast(a: {
  symbol: string
  price: number
  cond?: AlertCond
  message?: string
}): void {
  const custom = a.message?.trim()
  firePriceToast(alertMessage(a), a.symbol, 'alert', {
    head: 'Price alert',
    detail: COND_LABELS[a.cond ?? 'cross'] + ' ' + formatPrice(a.price),
    note: custom || undefined
  })
}

/** Toast of a met script or indicator alert, in the same card design: the alert's own text is the note. */
export function scriptAlertToast(title: string, symbol: string): void {
  firePriceToast(title, symbol, 'alert', { head: 'Script alert', note: title })
}

/** Whether an alert is met, given the previous close and the range traded since. */
export function alertHit(
  a: { price: number; cond?: AlertCond },
  prevClose: number,
  close: number,
  high: number,
  low: number
): boolean {
  const cond = a.cond ?? 'cross'
  if (cond === 'gt') return close > a.price
  if (cond === 'lt') return close < a.price
  if (a.price === prevClose || a.price < low || a.price > high) return false
  return cond === 'cross' || (cond === 'up' ? a.price > prevClose : a.price < prevClose)
}

/** Toast / message text of a price alert (custom message wins over the default). */
export function alertMessage(a: {
  symbol: string
  price: number
  cond?: AlertCond
  message?: string
}): string {
  if (a.message && a.message.trim()) return a.message
  return (
    instrumentLabel(a.symbol) + ' ' + COND_LABELS[a.cond ?? 'cross'] + ' ' + formatPrice(a.price)
  )
}
