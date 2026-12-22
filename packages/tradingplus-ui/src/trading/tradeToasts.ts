import { firePriceToast } from '../alerts/toastEvents'
import type { OrderKind } from '../alerts/toastEvents'
import type { Side } from './paperEngine'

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
