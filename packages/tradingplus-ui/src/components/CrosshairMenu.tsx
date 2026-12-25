import { COLOR } from '../state/tokens'
import { useEffect, useMemo, useState } from 'react'
import type { MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import { formatPrice, realTime } from '@tradingplus/chart-engine'
import type { Viewport } from '@tradingplus/chart-engine'
import { instrumentLabel, parseInstrument } from '@tradingplus/data-adapters'
import { Popup, PopupDivider, PopupItem } from './Popup'
import { getCrosshair, useCrosshair } from '../chart/crosshairStore'
import { drawingId, useStore } from '../state/store'
import { menuPrice, snapPrice, usePrice, useTrading } from '../trading/tradingApi'
import { currentAdapter } from '../trading/tradingApi'
import { restingType as typeAt } from '../trading/tradingApi'
import type { OrderType } from '../trading/tradingApi'
import type { Side } from '../trading/tradingApi'
import { symKey } from '../trading/tradingApi'
import { useOrders } from '../trading/tradingApi'
import { positionsOf } from '../trading/tradingApi'
import { adjustOrders, useSplits } from '../trading/tradingApi'

const icon = (d: string) => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d={d} />
  </svg>
)

const MENU_EVENT = 'tradingplus:price-menu'

/** Right click on the plot: the same menu as the "+" button, at the crosshair price. */
export function openPriceMenu(e: MouseEvent): void {
  // a phone's long press also fires contextmenu; there the hold only pins the crosshair
  if (
    e.type === 'contextmenu' &&
    window.matchMedia('(max-width: 767px) and (pointer: coarse)').matches
  )
    return e.preventDefault()
  if (e.defaultPrevented || (e.target as HTMLElement).closest('input, textarea, button')) return
  const price = getCrosshair()?.price
  if (price === undefined || !Number.isFinite(price)) return
  e.preventDefault()
  window.dispatchEvent(
    new CustomEvent(MENU_EVENT, { detail: { x: e.clientX, y: e.clientY, price } })
  )
}

/** Menu Buy / Sell: a paper order is placed right away, a live one only opens the ticket. */
function orderAt(symbol: string, side: Side, price: number, ltp: number): void {
  const type = typeAt(side, price, ltp)
  const adapter = currentAdapter()
  if (!adapter.caps.trade) return
  if (adapter.caps.real) return draftAt(symbol, side, type, price)
  const at = snapPrice(symbol, price)
  void adapter.place({ sym: symbol, side, type, qty: 1, price: at, product: 'I' }, ltp)
}

/** Opens the order ticket prefilled at a price; nothing is sent from here. */
function draftAt(symbol: string, side: Side, type: OrderType, price: number): void {
  useTrading.getState().setDraft({
    sym: symbol,
    side,
    type,
    qty: 1,
    price: snapPrice(symbol, price),
    product: 'I'
  })
}

/** "+" button flush against the price label; click opens the price menu at the cursor. Mount as a sibling of the price axis. */
export function CrosshairMenu({ viewport, symbol }: { viewport: Viewport; symbol: string }) {
  const crosshair = useCrosshair()
  const [menu, setMenu] = useState<{ x: number; y: number; price: number } | null>(null)
  const replaying = useStore((s) => s.replay.active || s.replay.picking)
  const tradable = !!parseInstrument(symbol) && !replaying
  const ltp = usePrice(tradable ? symbol : null)
  const orderKey = symKey(symbol.slice(symbol.indexOf(':') + 1))
  const rawOrders = useOrders((s) => s.orders)
  const splitMap = useSplits((s) => s.map)
  const pos = useMemo(
    () =>
      positionsOf(adjustOrders(rawOrders, splitMap).filter((o) => o.sym === orderKey)).get(
        orderKey
      ),
    [rawOrders, splitMap, orderKey]
  )
  const openNet = pos && Math.abs(pos.net) > 1e-6 ? pos.net : 0

  useEffect(() => setMenu(null), [symbol])

  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ x: number; y: number; price: number }>).detail
      setMenu({ ...d, price: menuPrice(symbol, d.price) })
    }
    window.addEventListener(MENU_EVENT, on)
    return () => window.removeEventListener(MENU_EVENT, on)
  }, [symbol])

  // Alt+Shift+B = buy at the crosshair price, Shift+T = order ticket there
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const buy = e.altKey && e.shiftKey && e.code === 'KeyB'
      const order = !e.altKey && e.shiftKey && e.code === 'KeyT'
      if ((!buy && !order) || e.ctrlKey || e.metaKey) return
      const t = e.target as HTMLElement
      if (t.closest?.('input, textarea, select, [contenteditable], [role=dialog]')) return
      const c = getCrosshair()
      if (!c || !tradable || ltp === null) return
      e.preventDefault()
      e.stopPropagation()
      if (buy) orderAt(symbol, 'BUY', c.price, ltp)
      else draftAt(symbol, 'BUY', typeAt('BUY', c.price, ltp), c.price)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [symbol, tradable, ltp])

  const span = viewport.top - viewport.bottom || 1
  const frac = crosshair ? (crosshair.price - viewport.bottom) / span : NaN
  const close = () => setMenu(null)
  const run = (fn: () => void) => () => {
    fn()
    close()
  }
  const name = parseInstrument(symbol) ? instrumentLabel(symbol) : symbol
  const at = menu ? formatPrice(menu.price) : ''

  return (
    <>
      {crosshair && frac >= 0 && frac <= 1 && (
        <div className="pointer-events-none absolute bottom-0 right-[var(--price-w)] top-0 z-[var(--z-hud)] w-0">
          <div
            className="absolute right-0 -translate-y-1/2"
            style={{ top: (1 - frac) * 100 + '%' }}
          >
            <button
              type="button"
              title={'Alerts and orders at ' + formatPrice(menuPrice(symbol, crosshair.price))}
              aria-label="Price menu"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                setMenu({ x: e.clientX, y: e.clientY, price: menuPrice(symbol, crosshair.price) })
              }}
              className="pointer-events-auto flex h-5 w-5 cursor-pointer items-center justify-center rounded-l bg-raised text-fg hover:bg-border hover:text-strong"
            >
              {icon('M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20M8 12h8M12 8v8')}
            </button>
          </div>
        </div>
      )}
      {menu &&
        createPortal(
          <div
            className="fixed z-[var(--z-popup)]"
            style={{ left: menu.x, top: menu.y }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <Popup
              onClose={close}
              className="left-0 top-0 w-max max-w-[calc(100vw-16px)] whitespace-nowrap"
            >
              <PopupItem
                icon={icon('M12 5a8 8 0 1 0 0 16 8 8 0 1 0 0-16M12 10v6M9 13h6M5 3 2 6M19 3l3 3')}
                title="Alt + A"
                onClick={run(() => useStore.getState().addPriceAlert(menu.price))}
              >
                Add alert on {name} at {at}
              </PopupItem>
              {tradable && (
                <>
                  <PopupDivider />
                  {ltp === null && (
                    <PopupItem onClick={close}>Waiting for a price to trade</PopupItem>
                  )}
                  {ltp !== null && (
                    <>
                      {(['BUY', 'SELL'] as const).map((side) => (
                        <PopupItem
                          key={side}
                          icon={icon(side === 'BUY' ? 'm6 15 6-6 6 6' : 'm6 9 6 6 6-6')}
                          title={side === 'BUY' ? 'Alt + Shift + B' : undefined}
                          onClick={run(() => orderAt(symbol, side, menu.price, ltp))}
                        >
                          {side === 'BUY' ? 'Buy' : 'Sell'} 1 {name} @ {at}{' '}
                          {typeAt(side, menu.price, ltp).toLowerCase()}
                        </PopupItem>
                      ))}
                      <PopupItem
                        icon={icon('M4 4h16v16H4zM7 15l3-4 3 2 4-5')}
                        title="Shift + T"
                        onClick={run(() =>
                          draftAt(symbol, 'BUY', typeAt('BUY', menu.price, ltp), menu.price)
                        )}
                      >
                        Add order on {name} at {at}
                      </PopupItem>
                    </>
                  )}
                </>
              )}
              <PopupDivider />
              <PopupItem
                icon={icon('M2 12h7M15 12h7M12 9a3 3 0 1 0 0 6 3 3 0 1 0 0-6')}
                title="Alt + H"
                onClick={run(() => {
                  const c = getCrosshair()
                  useStore.getState().addDrawing({
                    id: drawingId(),
                    tool: 'hline',
                    points: [{ time: realTime(c?.time ?? viewport.right), price: menu.price }],
                    color: COLOR.accent
                  })
                })}
              >
                Draw horizontal line at {at}
              </PopupItem>
              <PopupItem
                icon={icon('M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z')}
                onClick={run(() => {
                  const c = getCrosshair()
                  window.dispatchEvent(
                    new CustomEvent('tradingplus:note', {
                      detail: { time: c?.time, price: menu.price }
                    })
                  )
                })}
              >
                Add note at {at}
              </PopupItem>
              {openNet !== 0 && (
                <PopupItem
                  icon={icon('M5 12l5 5L20 7')}
                  onClick={run(() => {
                    const src = rawOrders.find((o) => o.sym === orderKey)?.src
                    useOrders.getState().addManual({
                      id: 'manual|' + orderKey + '|' + Date.now(),
                      sym: orderKey,
                      side: openNet > 0 ? 'SELL' : 'BUY',
                      qty: Math.abs(openNet),
                      price: Math.round(menu.price * 100) / 100,
                      time: Math.floor(Date.now() / 1000),
                      manual: true,
                      src
                    })
                  })}
                >
                  Close {name} position at {at}
                </PopupItem>
              )}
            </Popup>
          </div>,
          document.body
        )}
    </>
  )
}
