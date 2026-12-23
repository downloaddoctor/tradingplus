// Order and alert toasts are requested through a window event, so logic modules (alerts, trading) never import UI.
// components/AlertToasts.tsx listens to PRICE_EVENT and renders them. Builders live in toastBuilders.ts.

import type { OrderKind, ToastChange, ToastExtra } from '../state/types'
export type { OrderKind, ToastChange, ToastExtra }

export const PRICE_EVENT = 'tradingplus:price-alert'

export interface PriceToast extends ToastExtra {
  title: string
  // symbol the alert belongs to when it is not the one on the chart (watchAlerts.ts)
  symbol?: string
  kind?: OrderKind
}

/** Everything a toast card shows. The log and notification title is derived from it by toastTitle. */
export interface ToastSpec extends ToastExtra {
  kind: OrderKind
  // symbol the toast belongs to when it is not the one on the chart
  symbol?: string
  head: string
}

// 0.3 s delay + two flashes of 0.5 s (see .alert-flash in toasts.css) plus a small margin
export const PRICE_FLASH_MS = 1350

/** The one place the plain-text title (alert log, system notification) is built: 'Head · Buy · detail · note · PRICE 1 → 2'. */
export function toastTitle(s: ToastSpec): string {
  const side = s.side ? (s.side === 'BUY' ? 'Buy' : 'Sell') : ''
  const rows = (s.changes ?? [])
    .map((c) => c.label + ' ' + (c.from ?? 'not set') + ' → ' + (c.to ?? 'removed'))
    .join(' · ')
  return [s.head, side, s.detail, s.note, rows].filter(Boolean).join(' · ')
}

/** Shows a toast card (with beep unless quiet) and writes it to the alert log. */
export function fireToast(s: ToastSpec): void {
  const { kind, symbol, ...extra } = s
  window.dispatchEvent(
    new CustomEvent<PriceToast>(PRICE_EVENT, {
      detail: { title: toastTitle(s), symbol, kind, ...extra }
    })
  )
}
