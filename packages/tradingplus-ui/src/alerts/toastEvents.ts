// Order and alert toasts are requested through a window event, so logic modules (alerts, trading) never import UI.
// components/AlertToasts.tsx listens to PRICE_EVENT and renders them.

export type OrderKind = 'placed' | 'modified' | 'cancelled' | 'executed' | 'rejected' | 'held'

export const PRICE_EVENT = 'tradingplus:price-alert'

/** One changed field of a modified order: the card shows 'label  from → to'. */
export interface ToastChange {
  label: string
  from?: number
  to?: number
}

/** Structured part of an order toast: the card shows it instead of the plain title line. */
export interface ToastExtra {
  // what happened, e.g. 'Order modified'
  head?: string
  side?: 'BUY' | 'SELL'
  detail?: string
  // longer text shown wrapped under the headline, e.g. why the broker refused an order
  note?: string
  // true = no beep (a follow-up of a toast that already beeped)
  quiet?: boolean
  changes?: ToastChange[]
}

export interface PriceToast extends ToastExtra {
  title: string
  // symbol the alert belongs to when it is not the one on the chart (watchAlerts.ts)
  symbol?: string
  kind?: OrderKind
}

// 0.3 s delay + two flashes of 0.5 s (see .alert-flash in toasts.css) plus a small margin
export const PRICE_FLASH_MS = 1350

/** Shows a toast (with beep) for a triggered price alert. */
export function firePriceToast(
  title: string,
  symbol?: string,
  kind?: OrderKind,
  extra?: ToastExtra
): void {
  window.dispatchEvent(
    new CustomEvent<PriceToast>(PRICE_EVENT, { detail: { title, symbol, kind, ...extra } })
  )
}
