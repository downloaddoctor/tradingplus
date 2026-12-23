// Order and alert toasts are requested through a window event, so logic modules (alerts, trading) never import UI.
// components/AlertToasts.tsx listens to PRICE_EVENT and renders them.

import type { OrderKind, ToastChange, ToastExtra } from '../state/types'
export type { OrderKind, ToastChange, ToastExtra }

export const PRICE_EVENT = 'tradingplus:price-alert'

export interface PriceToast extends ToastExtra {
  title: string
  // symbol the alert belongs to when it is not the one on the chart (watchAlerts.ts)
  symbol?: string
  kind?: OrderKind
}

// 0.3 s delay + two flashes of 0.5 s (see .alert-flash in toasts.css) plus a small margin
export const PRICE_FLASH_MS = 1350

/** A neutral notice in the card design (split check result, background news). */
export function infoToast(symbol: string | undefined, head: string, note: string): void {
  firePriceToast(head + ' · ' + note, symbol, 'info', { head, note })
}

/** A problem that is not a refused order (storage, data, a failed check). */
export function errorToast(symbol: string | undefined, head: string, note: string): void {
  firePriceToast(head + ' · ' + note, symbol, 'error', { head, note })
}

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
