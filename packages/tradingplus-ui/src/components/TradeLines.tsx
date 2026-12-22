import { useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import { formatPrice } from '@tradingplus/chart-engine'
import type { Viewport } from '@tradingplus/chart-engine'
import { useStore } from '../state/store'
import { isIndianSym } from '../trading/brokers/registry'
import {
  exitsAllowed,
  placeLive,
  placePaper,
  snapPrice,
  useTrading,
  usePrice
} from '../trading/trading'
import { AccountScope, useAccount, useActiveKind, useAdapter } from '../trading/tradingLayer'
import type { OpenItem, PendingItem } from '../trading/accountTypes'
import { firePriceToast } from '../alerts/toastEvents'
import { ConfirmDialog } from './ConfirmDialog'
import { levelError, restingType } from '../trading/paperEngine'
import type { Side } from '../trading/paperEngine'
import { tradeToast } from '../trading/tradeToasts'
import { symKey } from '../trading/orders'
import { useOrders } from '../trading/ordersStore'
import { positionsOf } from '../trading/positions'
import { adjustOrders, useSplitsFor } from '../trading/splits'
import { useScenePaint } from './SceneCanvas'
import { useTradeSettings } from '../trading/tradeSettings'
import { local } from '../data'

import { LEVELS, BOX_H, TIP, GRIP, TAG_W, CHIP_KEY, readChipX, cell, sum } from './tradeLinesLayout'
import type { Level, Group, Cell, LevelLay, HandleLay, GroupLay } from './tradeLinesLayout'
import { paintPlot, paintPrice } from './tradeLinesPaint'
import type { PaintState } from './tradeLinesPaint'

/**
 * Order / position lines, all painted on the shared scene canvas. Only small transparent divs sit on top
 * for pointer input and the app tooltip. Hover a chip or its line to drag TP or SL out of it; drag chips to
 * move them, the round button removes. Edits resting orders and positions in paper mode, and the ticket
 * draft in both modes.
 */
export function TradeLines(p: { viewport: Viewport; symbol: string }) {
  const kind = useActiveKind()
  return kind === 'live' ? (
    <AccountScope kind="live">
      <LiveFeed {...p} />
    </AccountScope>
  ) : (
    <TradeLinesView {...p} live={null} />
  )
}

// the live broker account of the chart: open positions and waiting orders, read through the same layer as the orders panel
function LiveFeed(p: { viewport: Viewport; symbol: string }) {
  const { data } = useAccount()
  const { loadPending } = data
  useEffect(() => {
    loadPending?.()
  }, [loadPending])
  return <TradeLinesView {...p} live={{ open: data.open, pending: data.pending }} />
}

interface LiveChart {
  open: OpenItem[]
  pending: PendingItem[]
}

function TradeLinesView({
  viewport,
  symbol,
  live
}: {
  viewport: Viewport
  symbol: string
  live: LiveChart | null
}) {
  const paper = useTrading((s) => s.paper)
  const draft = useTrading((s) => s.draft)
  const editable = useAdapter().caps.editOrders
  const setDraft = useTrading((s) => s.setDraft)
  const update = useTrading((s) => s.update)
  const replaying = useStore((s) => s.replay.active || s.replay.picking)
  const pos = editable ? paper.positions[symbol] : undefined
  const mine = draft && draft.sym === symbol ? draft : null
  const waiting = editable && paper.orders.some((o) => o.sym === symbol)
  // open position of the imported broker report for this symbol
  const importedKey = symKey(symbol.slice(symbol.indexOf(':') + 1))
  const importedOrders = useOrders((s) => s.orders)
  const importedSplits = useSplitsFor([importedKey])
  const imp = useMemo(
    () =>
      positionsOf(
        adjustOrders(importedOrders, importedSplits).filter((o) => o.sym === importedKey)
      ).get(importedKey),
    [importedOrders, importedSplits, importedKey]
  )
  const openImp = !!imp && Math.abs(imp.net) > 1e-6 && imp.avg > 0
  const livePos = live?.open.find((x) => x.sym === symbol)
  const livePending = (live?.pending ?? []).filter((x) => x.sym === symbol && x.price !== null)
  const ltp = usePrice(
    pos || mine || waiting || openImp || livePos || livePending.length ? symbol : null
  )
  const rootRef = useRef<HTMLDivElement>(null)
  // live close / cancel asks first, in the app's own modal
  const [ask, setAsk] = useState<{
    title: string
    message: string
    label: string
    run: () => void | Promise<void>
  } | null>(null)
  // chip widths only ever grow: one width shared by TP and SL, and the widest label seen per entry chip
  const levelW = useRef(0)
  const entryW = useRef(new Map<string, number>())
  const [chipX, setChipX] = useState(readChipX)
  const grabX = useRef<number | null>(null)
  const [drag, setDrag] = useState<{ id: string; price: number } | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  // chip under the pointer (shows its grip and remove button)
  const [over, setOver] = useState<string | null>(null)
  // TP / SL handle under the pointer: tints the chart on its side of the line
  const [zone, setZone] = useState<string | null>(null)

  const span = viewport.top - viewport.bottom || 1
  const fracOf = (price: number) => (price - viewport.bottom) / span
  const topOf = (price: number) => (1 - fracOf(price)) * 100 + '%'
  const visible = (price: number) => fracOf(price) >= 0 && fracOf(price) <= 1

  const groups: Group[] = []

  if (pos && !replaying) {
    const side: Side = pos.qty > 0 ? 'BUY' : 'SELL'
    const gain = ltp === null ? null : (ltp - pos.avg) * pos.qty
    const currency = symbol.startsWith('binance:')
      ? 'USD'
      : isIndianSym(symbol) || /\.(NS|BO)$/.test(symbol)
        ? 'INR'
        : ''
    groups.push({
      key: 'pos',
      side,
      qty: Math.abs(pos.qty),
      label:
        gain === null
          ? '...'
          : (gain >= 0 ? '+' : '-') + formatPrice(Math.abs(gain)) + ' ' + currency,
      labelColor: gain === null ? undefined : gain >= 0 ? 'var(--color-up)' : 'var(--color-down)',
      price: pos.avg,
      color: side === 'BUY' ? 'var(--color-accent)' : 'var(--color-down)',
      sl: pos.sl,
      tp: pos.tp,
      remove:
        ltp === null
          ? undefined
          : () =>
              placePaper(
                {
                  sym: symbol,
                  side: side === 'BUY' ? 'SELL' : 'BUY',
                  type: 'MARKET',
                  qty: Math.abs(pos.qty),
                  product: 'I'
                },
                ltp
              ),
      setLevel: (k, v) => {
        // a level on the wrong side of the market would fire at once
        const bad =
          v !== undefined &&
          (ltp === null ||
            levelError(side, ltp, k === 'sl' ? v : undefined, k === 'tp' ? v : undefined))
        if (bad) return
        update((s) => {
          const p = s.positions[symbol]
          return p ? { ...s, positions: { ...s.positions, [symbol]: { ...p, [k]: v } } } : s
        })
        tradeToast({
          kind: v === undefined ? 'cancelled' : 'modified',
          title:
            (k === 'sl' ? 'Stop loss' : 'Take profit') +
            (v === undefined ? ' removed on' : ' set on'),
          symbol,
          side,
          detail: v === undefined ? '' : 'position, at ' + formatPrice(v)
        })
      }
    })
  }

  // waiting exit orders of the live position: an opposite order beyond the price is its target, below it is its stop loss
  const exitOrders: PendingItem[] = []
  if (livePos && !replaying) {
    const net = livePos.net
    const side: Side = net > 0 ? 'BUY' : 'SELL'
    const px = ltp ?? livePos.ltp
    const gain = px === null ? null : (px - livePos.avg) * net * livePos.mult
    const prod = livePos.product
    const opp: Side = side === 'BUY' ? 'SELL' : 'BUY'
    const ref = px ?? livePos.avg
    let slOrder: PendingItem | undefined
    let tpOrder: PendingItem | undefined
    // a position of a broker without exits has no stop loss / target: an exit is a plain opposite order, drawn as its own line
    const plain = !exitsAllowed(symbol)
    for (const o of plain ? [] : livePending) {
      if (o.side !== opp || Number(o.text) > Math.abs(net) + 1e-6) continue
      const isTp = (side === 'BUY') === o.price! > ref
      if (isTp) tpOrder ??= o
      else slOrder ??= o
    }
    for (const o of [slOrder, tpOrder]) if (o) exitOrders.push(o)
    groups.push({
      key: 'pos',
      side,
      qty: Math.abs(net),
      label: gain === null ? '...' : (gain >= 0 ? '+' : '-') + formatPrice(Math.abs(gain)) + ' INR',
      labelColor: gain === null ? undefined : gain >= 0 ? 'var(--color-up)' : 'var(--color-down)',
      price: livePos.avg,
      color: side === 'BUY' ? 'var(--color-accent)' : 'var(--color-down)',
      sl: slOrder?.price ?? undefined,
      tp: tpOrder?.price ?? undefined,
      noLevels: plain,
      remove:
        px === null || !prod
          ? undefined
          : () =>
              setAsk({
                title: 'Close position',
                message: 'Close ' + Math.abs(net) + ' ' + livePos.name + ' at market?',
                label: 'Close',
                run: () => {
                  void placeLive(
                    {
                      sym: symbol,
                      side: side === 'BUY' ? 'SELL' : 'BUY',
                      type: 'MARKET',
                      qty: Math.abs(net),
                      product: prod
                    },
                    px
                  ).catch((e: unknown) =>
                    firePriceToast(
                      'Order rejected · ' + (e instanceof Error ? e.message : 'failed'),
                      symbol
                    )
                  )
                }
              }),
      setLevel: (k, v) => {
        const old = k === 'sl' ? slOrder : tpOrder
        if (!prod) {
          firePriceToast('Product of this position is unknown', symbol)
          return
        }
        if (v !== undefined && (px === null || (v > px === (side === 'BUY')) !== (k === 'tp'))) {
          firePriceToast('Level is on the wrong side of the price', symbol)
          return
        }
        const name = k === 'sl' ? 'stop loss' : 'target'
        setAsk({
          title: v === undefined ? 'Remove ' + name : 'Set ' + name,
          message:
            v === undefined
              ? 'Cancel the ' + name + ' order of ' + livePos.name + '?'
              : 'Send a ' +
                name +
                ' order for ' +
                Math.abs(net) +
                ' ' +
                livePos.name +
                ' at ' +
                formatPrice(v) +
                '?' +
                (old ? ' The current one is cancelled first.' : ''),
          label: v === undefined ? 'Remove' : 'Send order',
          run: async () => {
            try {
              if (old) await old.cancel()
              if (v !== undefined)
                await placeLive(
                  {
                    sym: symbol,
                    side: opp,
                    type: k === 'tp' ? 'LIMIT' : 'STOP',
                    qty: Math.abs(net),
                    price: v,
                    product: prod
                  },
                  px ?? livePos.avg
                )
            } catch (e) {
              firePriceToast(
                'Order rejected · ' + (e instanceof Error ? e.message : 'failed'),
                symbol
              )
            }
          }
        })
      }
    })
  }

  if (live && !replaying) {
    for (const o of livePending) {
      if (exitOrders.includes(o)) continue
      const side: Side = o.side ?? 'BUY'
      groups.push({
        key: 'live:' + o.id,
        side,
        qty: Number(o.text) || 0,
        label:
          (side === 'BUY' ? 'Buy ' : 'Sell ') + (o.detail.split(' · ')[0] || 'order').toLowerCase(),
        price: o.price!,
        move: o.modify
          ? (v) => {
              const to = snapPrice(symbol, v)
              setAsk({
                title: 'Modify order',
                message: 'Move this ' + o.name + ' order to ' + formatPrice(to) + '?',
                label: 'Modify order',
                run: () => {
                  void Promise.resolve(o.modify!(to)).catch((e: unknown) =>
                    firePriceToast(
                      'Modify failed · ' + (e instanceof Error ? e.message : 'failed'),
                      symbol
                    )
                  )
                }
              })
            }
          : undefined,
        color: side === 'BUY' ? 'var(--color-accent)' : 'var(--color-down)',
        noLevels: true,
        remove: () =>
          setAsk({
            title: 'Cancel order',
            message: 'Cancel this ' + o.name + ' order?',
            label: 'Cancel order',
            run: () => {
              void Promise.resolve(o.cancel()).catch((e: unknown) =>
                firePriceToast(
                  'Cancel failed · ' + (e instanceof Error ? e.message : 'failed'),
                  symbol
                )
              )
            }
          }),
        setLevel: () => {}
      })
    }
  }

  if (!pos && !livePos && imp && openImp && !replaying) {
    const side: Side = imp.net > 0 ? 'BUY' : 'SELL'
    const gain = ltp === null ? null : (ltp - imp.avg) * imp.net
    const ccy = /\.(NS|BO)$/.test(symbol) || isIndianSym(symbol) ? 'INR' : ''
    groups.push({
      key: 'pos',
      side,
      qty: Math.abs(Math.round(imp.net * 100) / 100),
      label:
        gain === null ? '...' : (gain >= 0 ? '+' : '-') + formatPrice(Math.abs(gain)) + ' ' + ccy,
      labelColor: gain === null ? undefined : gain >= 0 ? 'var(--color-up)' : 'var(--color-down)',
      price: imp.avg,
      color: side === 'BUY' ? 'var(--color-accent)' : 'var(--color-down)',
      noLevels: true,
      setLevel: () => {}
    })
  }

  if (editable && !replaying) {
    for (const o of paper.orders) {
      // the order being edited in the panel is drawn as the draft instead
      if (o.sym !== symbol || mine?.orderId === o.id) continue
      const kind = o.type === 'LIMIT' ? 'limit' : 'stop'
      const toast = (what: 'modified' | 'cancelled', price: number, type = o.type) =>
        tradeToast({
          kind: what,
          title: (type === 'LIMIT' ? 'Limit' : 'Stop') + ' order ' + what + ' on',
          symbol,
          side: o.side,
          detail: o.qty + ' at ' + formatPrice(price)
        })
      groups.push({
        key: o.id,
        side: o.side,
        qty: o.qty,
        label: (o.side === 'BUY' ? 'Buy ' : 'Sell ') + kind,
        price: o.price,
        color: o.side === 'BUY' ? 'var(--color-accent)' : 'var(--color-down)',
        sl: o.sl,
        tp: o.tp,
        labelAt: (v) =>
          (o.side === 'BUY' ? 'Buy ' : 'Sell ') +
          (ltp === null ? kind : restingType(o.side, v, ltp).toLowerCase()),
        move: (v) => {
          // without a price the waiting type is unknown, and the wrong one would fill at once
          if (ltp === null || levelError(o.side, v, o.sl, o.tp)) return
          const type = restingType(o.side, v, ltp)
          update((s) => ({
            ...s,
            orders: s.orders.map((x) => (x.id === o.id ? { ...x, price: v, type } : x))
          }))
          toast('modified', v, type)
        },
        remove: () => {
          update((s) => ({ ...s, orders: s.orders.filter((x) => x.id !== o.id) }))
          toast('cancelled', o.price)
        },
        setLevel: (k, v) => {
          const bad =
            v !== undefined &&
            levelError(o.side, o.price, k === 'sl' ? v : undefined, k === 'tp' ? v : undefined)
          if (bad) return
          update((s) => ({
            ...s,
            orders: s.orders.map((x) => (x.id === o.id ? { ...x, [k]: v } : x))
          }))
          toast('modified', o.price)
        }
      })
    }
  }

  if (mine && !replaying) {
    const market = mine.type === 'MARKET'
    const price = market ? ltp : mine.price
    if (price !== null && price !== undefined && Number.isFinite(price)) {
      groups.push({
        key: 'draft',
        side: mine.side,
        qty: mine.qty,
        labelAt: (v) =>
          (mine.orderId ? 'Edit ' : 'New ') +
          (mine.side === 'BUY' ? 'buy ' : 'sell ') +
          (ltp === null ? mine.type : restingType(mine.side, v, ltp)).toLowerCase(),
        // dragging picks limit or stop (a market draft too); the ticket can still change it
        move:
          ltp === null
            ? undefined
            : (v) => setDraft({ ...mine, price: v, type: restingType(mine.side, v, ltp) }),
        label:
          (mine.orderId ? 'Edit ' : 'New ') +
          (mine.side === 'BUY' ? 'buy ' : 'sell ') +
          mine.type.toLowerCase(),
        price,
        color: mine.side === 'BUY' ? 'var(--color-accent)' : 'var(--color-down)',
        sl: mine.sl,
        tp: mine.tp,
        remove: () => setDraft(null),
        setLevel: (k, v) => setDraft({ ...mine, [k]: v })
      })
    }
  }

  const currency = symbol.startsWith('binance:')
    ? 'USD'
    : isIndianSym(symbol) || /\.(NS|BO)$/.test(symbol)
      ? 'INR'
      : ''

  // everything the painters and the hit areas need, computed once per render
  const lays: GroupLay[] = groups.map((g) => {
    const price = drag?.id === g.key ? drag.price : g.price
    const dir = g.side === 'BUY' ? 1 : -1
    const label = drag?.id === g.key && g.labelAt ? g.labelAt(price) : g.label
    const cells: Cell[] = [cell(String(g.qty || ''))]
    if (g.key === 'pos') {
      const [main, ...rest] = label.split(' ')
      cells.push(cell(main, rest.join(' ') || undefined))
    } else cells.push(cell(label))
    const levels: LevelLay[] = []
    const handles: HandleLay[] = []
    for (const [k, short, color, name] of LEVELS) {
      const id = g.key + ':' + k
      const level = drag?.id === id ? drag.price : g[k]
      // the handle stays mounted while it is dragged: unmounting it would drop the pointer capture and end the drag
      if (g[k] === undefined && !g.noLevels)
        handles.push({ k, short, color, name, id, above: (k === 'tp' ? dir : -dir) > 0 })
      if (level === undefined) continue
      if (!Number.isFinite(level)) continue
      const gain = (level - price) * dir * g.qty
      const pct = price ? ((level - price) / price) * 100 : 0
      const lc: Cell[] = [cell(String(g.qty || ''))]
      if (Number.isFinite(gain))
        lc.push(cell((gain >= 0 ? '+' : '-') + formatPrice(Math.abs(gain)), currency || undefined))
      levels.push({
        k,
        short,
        color,
        id,
        level,
        cells: lc,
        w: sum(lc),
        title:
          (pct >= 0 ? '+' : '-') +
          Math.abs(pct).toFixed(2) +
          '% ' +
          (level >= price ? '+' : '-') +
          formatPrice(Math.abs(level - price))
      })
    }
    return {
      g,
      price,
      active: hover === g.key || !!drag?.id.startsWith(g.key + ':'),
      cells,
      w: sum(cells),
      levels,
      handles
    }
  })

  // start at fit-content; widen when a label grows, never narrow while the chip exists
  const lvNeed = Math.max(0, ...lays.flatMap((L) => L.levels.map((lv) => lv.cells[1]?.w ?? 0)))
  levelW.current = lays.some((L) => L.levels.length > 0) ? Math.max(levelW.current, lvNeed) : 0
  const liveKeys = new Set(lays.map((L) => L.g.key))
  for (const k of [...entryW.current.keys()]) if (!liveKeys.has(k)) entryW.current.delete(k)
  for (const L of lays) {
    const e = Math.max(entryW.current.get(L.g.key) ?? 0, L.cells[1].w)
    entryW.current.set(L.g.key, e)
    L.cells[1].w = e
    L.w = sum(L.cells)
    for (const lv of L.levels) {
      if (lv.cells[1]) lv.cells[1].w = levelW.current
      lv.w = sum(lv.cells)
    }
  }

  const priceAt = (e: PointerEvent) => {
    const rect = rootRef.current!.getBoundingClientRect()
    const y = Math.min(rect.height, Math.max(0, e.clientY - rect.top))
    return Math.round((viewport.top - (y / rect.height) * span) * 100) / 100
  }

  // on an unfilled order or draft, a TP / SL released on the entry chip is unset; a filled position keeps it (breakeven)
  const commitLevel = (L: GroupLay, k: Level, v: number) => {
    const away = Math.abs(v - L.price)
    if (L.g.key === 'pos' || (away / span) * rootRef.current!.clientHeight > BOX_H)
      L.g.setLevel(k, v)
    else if (L.g[k] !== undefined) L.g.setLevel(k, undefined)
  }

  // pointer handlers of anything draggable; commit gets the price on release
  const dragProps = (id: string, commit: (price: number) => void) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return
      e.preventDefault()
      e.stopPropagation()
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) setDrag({ id, price: priceAt(e) })
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      // a plain click moves nothing
      if (drag?.id !== id) return
      setDrag(null)
      commit(priceAt(e))
    },
    onPointerCancel: () => setDrag(null)
  })

  // Hover is decided from the pointer position against generous rectangles (chip, buttons, handles, level chips),
  // not from enter/leave events: no gap between them can drop it, and the painted state always matches.
  const probe = (px: number, py: number, W: number, H: number) => {
    if (drag) return null
    const x0 = W - chipX
    let g: string | null = null
    let o: string | null = null
    for (const L of lays) {
      if (visible(L.price)) {
        const dy = Math.abs(py - (1 - fracOf(L.price)) * H)
        const line = dy <= (window.innerWidth < 768 ? 14 : 6)
        const chip = px >= x0 - 56 && px <= x0 + L.w + TIP + 4 && dy <= 10
        const ext = L.active && px >= x0 - 56 && px <= x0 + 204 && dy <= 36
        if (line || chip || ext) g = g ?? L.g.key
      }
      for (const lv of L.levels) {
        if (!visible(lv.level)) continue
        const dy = Math.abs(py - (1 - fracOf(lv.level)) * H)
        if (px >= x0 - 56 && px <= x0 + lv.w + TIP + 4 && dy <= 10) {
          o = o ?? lv.id
          g = g ?? L.g.key
        }
      }
    }
    return { g, o }
  }
  // horizontal drag of the position chip: moves every chip and line label of the chart sideways
  const sideProps = (w: number) => {
    const end = (e: PointerEvent<HTMLElement>) => {
      if (grabX.current === null) return
      grabX.current = null
      if (e.currentTarget.hasPointerCapture(e.pointerId))
        e.currentTarget.releasePointerCapture(e.pointerId)
      try {
        local.setNumber(CHIP_KEY, chipX)
      } catch {
        // storage unavailable: the offset just is not remembered
      }
    }
    return {
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        if (e.button !== 0) return
        e.preventDefault()
        e.stopPropagation()
        e.currentTarget.setPointerCapture(e.pointerId)
        const r = rootRef.current!.getBoundingClientRect()
        grabX.current = e.clientX - r.left - (r.width - chipX)
      },
      onPointerMove: (e: PointerEvent<HTMLElement>) => {
        if (grabX.current === null || !e.currentTarget.hasPointerCapture(e.pointerId)) return
        const r = rootRef.current!.getBoundingClientRect()
        const left = e.clientX - r.left - grabX.current
        setChipX(Math.round(Math.min(r.width - 60, Math.max(w + TIP + 8, r.width - left))))
      },
      onPointerUp: end,
      onPointerCancel: end
    }
  }
  const probeRef = useRef(probe)
  probeRef.current = probe
  useEffect(() => {
    const onMove = (e: globalThis.PointerEvent) => {
      const r = rootRef.current?.getBoundingClientRect()
      if (!r) return
      const px = e.clientX - r.left
      const py = e.clientY - r.top
      const inside = px >= 0 && py >= 0 && px <= r.width && py <= r.height
      const res = inside ? probeRef.current(px, py, r.width, r.height) : { g: null, o: null }
      if (!res) return
      setHover(res.g)
      setOver(res.o)
    }
    window.addEventListener('pointermove', onMove)
    // a tap has no hover: the press itself selects the line under the finger
    window.addEventListener('pointerdown', onMove, true)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerdown', onMove, true)
    }
  }, [])

  const paintState: PaintState = { lays, chipX, zone, over, drag, fracOf, visible }
  useScenePaint(70, (ctx, W, H) => paintPlot(paintState, ctx, W, H))
  useScenePaint(70, (ctx, W, H) => paintPrice(paintState, ctx, W, H), { region: 'price' })

  if (replaying || (lays.length === 0 && !ask)) return null

  // transparent hit area at x offset dx from the chip's left edge
  const at = (dx: number) => 'calc(100% - ' + (chipX - dx) + 'px)'
  const hit = 'pointer-events-auto absolute touch-none select-none '

  return (
    <div ref={rootRef} className="pointer-events-none absolute inset-0 z-[var(--z-overlay)]">
      {ask && (
        <ConfirmDialog
          title={ask.title}
          message={ask.message}
          confirmLabel={ask.label}
          onCancel={() => setAsk(null)}
          onConfirm={() => {
            const run = ask.run
            setAsk(null)
            void run()
          }}
        />
      )}
      {lays.map((L) => {
        const { g } = L
        const y = { top: topOf(L.price), marginTop: -10 }
        // double click opens a waiting limit / stop order in the order panel for editing
        const openPanel = (e: { stopPropagation: () => void }) => {
          e.stopPropagation()
          const o = editable ? paper.orders.find((x) => x.id === g.key) : undefined
          if (!o) {
            // a live position opens the ticket to close it, with the TP / SL switches
            if (g.key === 'pos' && livePos?.product)
              setDraft({
                sym: symbol,
                side: livePos.net > 0 ? 'SELL' : 'BUY',
                type: 'MARKET',
                qty: Math.abs(livePos.net),
                product: livePos.product
              })
            return
          }
          setDraft({
            sym: o.sym,
            side: o.side,
            type: o.type,
            qty: o.qty,
            price: o.price,
            sl: o.sl,
            tp: o.tp,
            product: useTradeSettings.getState().product,
            orderId: o.id
          })
        }
        return (
          <div key={g.key}>
            {visible(L.price) && (
              <>
                {/* hovering the price line itself opens the TP / SL handles */}
                <div
                  className="pointer-events-auto absolute left-0 right-0 h-[10px]"
                  style={{ top: topOf(L.price), marginTop: -5 }}
                  onDoubleClick={openPanel}
                />
                <div
                  className={hit + 'h-5'}
                  style={{
                    ...y,
                    left: at(g.key !== 'pos' && g.move && L.active ? -GRIP : 0),
                    width:
                      L.w +
                      (g.key === 'pos' ? 0 : TIP) +
                      (g.key !== 'pos' && g.move && L.active ? GRIP : 0),
                    cursor: g.move ? 'ns-resize' : g.key === 'pos' ? 'ew-resize' : 'default'
                  }}
                  {...(g.move ? dragProps(g.key, g.move) : g.key === 'pos' ? sideProps(L.w) : {})}
                  onDoubleClick={openPanel}
                />
                {L.active && g.remove && (
                  <button
                    type="button"
                    title={g.key === 'pos' ? 'Close position' : 'Cancel'}
                    className={hit + 'h-5 cursor-pointer'}
                    style={{ ...y, left: at(-40), width: 20 }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={g.remove}
                  />
                )}
                {L.active &&
                  L.handles.map((h) => (
                    <div
                      key={h.k}
                      className={hit + 'h-5 cursor-ns-resize'}
                      style={{
                        top: topOf(L.price),
                        marginTop: h.above ? -36 : 16,
                        left: at(2),
                        width: TAG_W
                      }}
                      onPointerEnter={() => setZone(h.id)}
                      onPointerLeave={() => setZone((z) => (z === h.id ? null : z))}
                      {...dragProps(h.id, (v) => {
                        // the handle unmounts once the level exists, so no pointerleave fires
                        setZone(null)
                        commitLevel(L, h.k, v)
                      })}
                    />
                  ))}
              </>
            )}
            {L.levels.map((lv) => {
              if (!visible(lv.level)) return null
              const ly = { top: topOf(lv.level), marginTop: -10 }
              return (
                <div key={lv.k}>
                  <div
                    className={hit + 'h-5 cursor-ns-resize'}
                    style={{ ...ly, left: at(-GRIP), width: lv.w + TIP + GRIP }}
                    {...dragProps(lv.id, (v) => commitLevel(L, lv.k, v))}
                  />
                  {over === lv.id && (
                    <button
                      type="button"
                      title={'Remove ' + lv.short}
                      className={hit + 'h-5 cursor-pointer'}
                      style={{ ...ly, left: at(-40), width: 20 }}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => g.setLevel(lv.k, undefined)}
                    />
                  )}
                </div>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}
