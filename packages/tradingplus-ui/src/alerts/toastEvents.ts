// Order and alert toasts are requested through a window event, so logic modules (alerts, trading) never import UI.
// components/AlertToasts.tsx listens to PRICE_EVENT and renders them.

export type OrderKind = 'placed' | 'modified' | 'cancelled' | 'executed'

export const PRICE_EVENT = 'tradingplus:price-alert'

export interface PriceToast {
  title: string
  // symbol the alert belongs to when it is not the one on the chart (watchAlerts.ts)
  symbol?: string
  kind?: OrderKind
}

// 0.3 s delay + two flashes of 0.5 s (see .alert-flash in toasts.css) plus a small margin
export const PRICE_FLASH_MS = 1350

/** Shows a toast (with beep) for a triggered price alert. */
export function firePriceToast(title: string, symbol?: string, kind?: OrderKind): void {
  window.dispatchEvent(
    new CustomEvent<PriceToast>(PRICE_EVENT, { detail: { title, symbol, kind } })
  )
}
