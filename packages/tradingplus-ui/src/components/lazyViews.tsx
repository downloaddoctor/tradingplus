import { Suspense, createElement, lazy } from 'react'
import type { ComponentType, ReactNode } from 'react'

// Everything outside the chart, its indicators and the proxy gate loads on first render of the view, not in the first chunk.
// Each wrapper keeps the original name and props, so callers only differ by import path.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyFn = (props: any) => ReactNode

// Returns a component of the same type as the loaded one, so callers keep their prop types.
function lazyView<C extends AnyFn>(load: () => Promise<{ default: C }>): C {
  const View = lazy(load as unknown as () => Promise<{ default: ComponentType<object> }>)
  const Wrapped = (props: object) => (
    <Suspense fallback={null}>{createElement(View, props)}</Suspense>
  )
  return Wrapped as unknown as C
}

export const ReplayPicker = lazyView(() =>
  import('./ReplayPicker').then((m) => ({ default: m.ReplayPicker }))
)
export const ReplayBar = lazyView(() =>
  import('./ReplayBar').then((m) => ({ default: m.ReplayBar }))
)
export const LabelNav = lazyView(() => import('./LabelNav').then((m) => ({ default: m.LabelNav })))
export const ChartNotes = lazyView(() =>
  import('./ChartNotes').then((m) => ({ default: m.ChartNotes }))
)
export const FloatingToolbar = lazyView(() =>
  import('./FloatingToolbar').then((m) => ({ default: m.FloatingToolbar }))
)
export const Shortcuts = lazyView(() =>
  import('./Shortcuts').then((m) => ({ default: m.Shortcuts }))
)
export const SyncDialog = lazyView(() =>
  import('./SyncDialog').then((m) => ({ default: m.SyncDialog }))
)
export const OrdersDialog = lazyView(() =>
  import('./OrdersDialog').then((m) => ({ default: m.OrdersDialog }))
)
export const OrdersOverlay = lazyView(() =>
  import('./OrdersOverlay').then((m) => ({ default: m.OrdersOverlay }))
)
export const TradeLines = lazyView(() =>
  import('./TradeLines').then((m) => ({ default: m.TradeLines }))
)
export const TradeWidget = lazyView(() =>
  import('./TradeWidget').then((m) => ({ default: m.TradeWidget }))
)
export const AccountPanel = lazyView(() =>
  import('./AccountPanel').then((m) => ({ default: m.AccountPanel }))
)
export const Watchlist = lazyView(() =>
  import('./Watchlist').then((m) => ({ default: m.Watchlist }))
)
export const TradeMenu = lazyView(() =>
  import('./TradeMenu').then((m) => ({ default: m.TradeMenu }))
)
export const MobileNav = lazyView(() =>
  import('./MobileNav').then((m) => ({ default: m.MobileNav }))
)
