import { useEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import { formatPrice } from '@tradingplus/chart-engine'
import type { Viewport } from '@tradingplus/chart-engine'
import { instrumentKey } from '@tradingplus/data-adapters'
import { useStore } from '../state/store'
import { isIndianSym, restingType } from '../trading/tradingApi'
import { snapPrice, useTrading, usePrice, useOrderRules } from '../trading/trading'
import { AccountScope, useAccount, useActiveKind } from '../trading/tradingLayer'
import { firePriceToast } from '../alerts/toastEvents'
import { ConfirmDialog } from './ConfirmDialog'
import type { Side } from '../trading/paperEngine'
import { tradeToast } from '../trading/tradeToasts'
import { symKey } from '../trading/orders'
import { useScenePaint } from './SceneCanvas'
import { useTradeSettings } from '../trading/tradeSettings'
import { nameOf } from '../trading/format'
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
  return (
    <AccountScope kind={kind}>
      <TradeLinesView {...p} />
    </AccountScope>
  )
}

// what an edit was just sent as: a key that is present is the value the line shows until the broker's list agrees
interface Pin {
  price?: number
  sl?: number
  tp?: number
}
const sameNum = (a?: number, b?: number) =>
  a === undefined || b === undefined ? a === b : Math.abs(a - b) < 1e-6
const pinDone = (pin: Pin, now: { price?: number | null; sl?: number; tp?: number }) =>
  (!('price' in pin) || sameNum(pin.price, now.price ?? undefined)) &&
  (!('sl' in pin) || sameNum(pin.sl, now.sl)) &&
  (!('tp' in pin) || sameNum(pin.tp, now.tp))

// every account (demo, live broker, imported report) is read through the same AccountData: this view never asks which one it is
function TradeLinesView({ viewport, symbol }: { viewport: Viewport; symbol: string }) {
  const { data, adapter } = useAccount()
  const { loadPending } = data
  useEffect(() => {
    loadPending?.()
  }, [loadPending])
  const draft = useTrading((s) => s.draft)
  const setDraft = useTrading((s) => s.setDraft)
  const unit = useOrderRules(symbol).unit ?? 1
  const replaying = useStore((s) => s.replay.active || s.replay.picking)
  const mine = draft && draft.sym === symbol ? draft : null
  const importedKey = symKey(symbol.slice(symbol.indexOf(':') + 1))
  const sameSym = (s: string) =>
    s === symbol ||
    s === importedKey ||
    instrumentKey(s) === instrumentKey(symbol) ||
    (!s.startsWith('#') && nameOf(s) === nameOf(symbol))
  const acct = data.open.find((x) => sameSym(x.sym) && Math.abs(x.net) > 1e-6)
  const pending = data.pending.filter((x) => sameSym(x.sym) && x.price !== null)
  const ltp = usePrice(acct || mine || pending.length ? symbol : null)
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
  // time of the last drag, so its closing click is ignored
  const moved = useRef(0)
  const [drag, setDrag] = useState<{ id: string; price: number } | null>(null)
  // price a modified order was just sent to: its line stays there until the broker's list shows the same price
  const [moving, setMoving] = useState<Record<string, Pin>>({})
  useEffect(() => {
    setMoving((m) => {
      const n = { ...m }
      let changed = false
      for (const id of Object.keys(m)) {
        const now = id === 'pos' ? acct : pending.find((x) => x.id === id)
        if (!now || pinDone(m[id], now)) {
          delete n[id]
          changed = true
        }
      }
      return changed ? n : m
    })
  }, [pending, acct?.sl, acct?.tp])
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

  const moveTo = (id: string, pin: Pin, run: () => Promise<void>) => {
    const clear = () =>
      setMoving((m) => {
        const n = { ...m }
        delete n[id]
        return n
      })
    setMoving((m) => ({ ...m, [id]: { ...m[id], ...pin } }))
    return run().then(
      // the broker may round the price: never keep the line pinned for good
      () => void window.setTimeout(clear, 10000),
      (e: unknown) => {
        clear()
        throw e
      }
    )
  }
  const hidden = new Set(acct?.exitIds ?? [])
  const fail = (what: string) => (e: unknown) =>
    firePriceToast(what + ' · ' + (e instanceof Error ? e.message : 'failed'), symbol)
  // an account that sends real requests asks first, in the app's own modal; the others act at once
  const act = (title: string, message: string, label: string, run: () => void | Promise<void>) =>
    data.confirmCancel ? setAsk({ title, message, label, run }) : void run()

  if (acct && !replaying) {
    const net = acct.net
    const posPin = moving.pos ?? {}
    const side: Side = net > 0 ? 'BUY' : 'SELL'
    const px = ltp ?? acct.ltp
    const gain = px === null ? null : (px - acct.avg) * net * acct.mult
    const ccy = symbol.startsWith('binance:')
      ? 'USD'
      : isIndianSym(symbol) || /\.(NS|BO)$/.test(symbol)
        ? 'INR'
        : ''
    groups.push({
      key: 'pos',
      side,
      qty: Math.abs(Math.round(net * 100) / 100),
      label:
        gain === null ? '...' : (gain >= 0 ? '+' : '-') + formatPrice(Math.abs(gain)) + ' ' + ccy,
      labelColor: gain === null ? undefined : gain >= 0 ? 'var(--color-up)' : 'var(--color-down)',
      price: acct.avg,
      color: side === 'BUY' ? 'var(--color-accent)' : 'var(--color-down)',
      sl: 'sl' in posPin ? posPin.sl : acct.sl,
      tp: 'tp' in posPin ? posPin.tp : acct.tp,
      noLevels: !acct.setExits,
      remove:
        data.closeNow && px !== null
          ? () =>
              act(
                'Close position',
                'Close ' + Math.abs(net) + ' ' + acct.name + ' at market?',
                'Close',
                () => data.closeNow!({ ...acct, ltp: px })
              )
          : undefined,
      setLevel: (k, v) => {
        const name = k === 'sl' ? 'stop loss' : 'target'
        act(
          v === undefined ? 'Remove ' + name : 'Set ' + name,
          v === undefined
            ? 'Remove the ' + name + ' of ' + acct.name + '?'
            : 'Set the ' +
                name +
                ' of ' +
                acct.name +
                ' at ' +
                formatPrice(v) +
                '? An existing one is replaced.',
          v === undefined ? 'Remove' : 'Set ' + name,
          async () => {
            try {
              await moveTo('pos', { [k]: v }, () =>
                acct.setExits!({ sl: acct.sl, tp: acct.tp, [k]: v })
              )
              tradeToast({
                kind: v === undefined ? 'cancelled' : 'modified',
                title:
                  (k === 'sl' ? 'Stop loss' : 'Take profit') +
                  (v === undefined ? ' removed on' : ' set on'),
                symbol,
                side,
                detail: 'position',
                before: k === 'sl' ? { sl: acct.sl } : { tp: acct.tp },
                after: k === 'sl' ? { sl: v } : { tp: v }
              })
            } catch (e) {
              fail('Exit rejected')(e)
            }
          }
        )
      }
    })
  }

  if (!replaying) {
    for (const o of pending) {
      // exit orders of the position are its levels; the order being edited in the panel is drawn as the draft
      if (hidden.has(o.id) || mine?.orderId === o.id) continue
      const side: Side = o.side ?? 'BUY'
      const qty = o.qty ?? (Number(o.text) || 0)
      const pin = moving[o.id] ?? {},
        at = pin.price ?? o.price!,
        sl = 'sl' in pin ? pin.sl : o.sl,
        tp = 'tp' in pin ? pin.tp : o.tp
      const word = (v: number) =>
        (side === 'BUY' ? 'Buy ' : 'Sell ') +
        (ltp === null ? 'order' : restingType(side, v, ltp).toLowerCase())
      groups.push({
        key: 'o:' + o.id,
        side,
        qty,
        label: word(at),
        labelAt: word,
        price: at,
        color: side === 'BUY' ? 'var(--color-accent)' : 'var(--color-down)',
        sl,
        tp,
        noLevels: !o.modify || !adapter.exits(symbol),
        move: o.modify
          ? (v) => {
              const to = snapPrice(symbol, v)
              if (data.noStops && ltp !== null && restingType(side, to, ltp) === 'STOP')
                return firePriceToast(
                  'Stop orders are not allowed on this account · only market or limit orders',
                  symbol
                )
              act(
                'Modify order',
                'Move this ' + o.name + ' order to ' + formatPrice(to) + '?',
                'Modify order',
                () =>
                  moveTo(o.id, { price: to }, () => o.modify!({ price: to, qty }))
                    .then(() =>
                      tradeToast({
                        kind: 'modified',
                        title: 'Order modified on',
                        symbol,
                        side,
                        detail: o.name,
                        before: { price: o.price ?? undefined },
                        after: { price: to }
                      })
                    )
                    .catch(fail('Modify failed'))
              )
            }
          : undefined,
        remove: () =>
          act('Cancel order', 'Cancel this ' + o.name + ' order?', 'Cancel order', () =>
            Promise.resolve(o.cancel())
              .then(() =>
                tradeToast({
                  kind: 'cancelled',
                  title: 'Order cancelled on',
                  symbol,
                  side,
                  detail: o.name
                })
              )
              .catch(fail('Cancel failed'))
          ),
        setLevel: (k, v) =>
          void moveTo(o.id, { [k]: v }, () => o.modify!({ price: at, qty, sl, tp, [k]: v }))
            .then(() =>
              tradeToast({
                kind: 'modified',
                title: (k === 'sl' ? 'Stop loss' : 'Take profit') + ' set on',
                symbol,
                side,
                detail: o.name,
                before: k === 'sl' ? { sl: o.sl } : { tp: o.tp },
                after: k === 'sl' ? { sl: v } : { tp: v }
              })
            )
            .catch(fail('Modify failed'))
      })
    }
  }
  if (mine && mine.edit !== 'position' && !replaying) {
    const market = mine.type === 'MARKET'
    const price = market ? ltp : mine.price
    if (price !== null && price !== undefined && Number.isFinite(price)) {
      groups.push({
        key: 'draft',
        side: mine.side,
        qty: Math.round(mine.qty * unit * 1e8) / 1e8,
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

  // a click on a line opens its order panel: a waiting order (price, size, exits) or the position (exits only)
  const openEdit = (key: string) => {
    if (key === 'pos' && acct) {
      const exits = groups.find((x) => x.key === 'pos')
      setDraft({
        sym: symbol,
        side: acct.net > 0 ? 'BUY' : 'SELL',
        type: 'MARKET',
        qty: Math.max(1, Math.round(Math.abs(acct.net) / unit)),
        price: acct.avg,
        sl: exits?.sl,
        tp: exits?.tp,
        product: acct.product ?? 'I',
        edit: 'position',
        before: { sl: exits?.sl, tp: exits?.tp },
        commit: async (t) => {
          if (!acct.setExits) throw new Error('This account cannot change exits')
          await moveTo('pos', { sl: t.sl, tp: t.tp }, () => acct.setExits!({ sl: t.sl, tp: t.tp }))
        }
      })
      return
    }
    const o = pending.find((x) => 'o:' + x.id === key)
    const modify = o?.modify
    if (!o || !modify) return
    const side: Side = o.side ?? 'BUY'
    setDraft({
      sym: symbol,
      side,
      type: ltp === null ? 'LIMIT' : restingType(side, o.price!, ltp),
      qty: Math.max(1, Math.round((o.qty ?? (Number(o.text) || 0)) / unit)),
      price: o.price!,
      sl: o.sl,
      tp: o.tp,
      product: o.product ?? useTradeSettings.getState().product,
      orderId: o.id,
      edit: 'order',
      before: {
        price: o.price ?? undefined,
        qty: Math.max(1, Math.round((o.qty ?? (Number(o.text) || 0)) / unit)),
        sl: o.sl,
        tp: o.tp
      },
      commit: (t) =>
        data.noStops && t.type === 'STOP'
          ? Promise.reject(
              new Error('Stop orders are not allowed on this account · only market or limit orders')
            )
          : moveTo(o.id, { price: t.price ?? o.price!, sl: t.sl, tp: t.tp }, () =>
              modify({
                price: t.price ?? o.price!,
                qty: Math.round(t.qty * unit * 1e8) / 1e8,
                type: t.type === 'MARKET' ? undefined : t.type,
                sl: t.sl,
                tp: t.tp
              })
            )
    })
  }
  const priceAt = (e: PointerEvent) => {
    const rect = rootRef.current!.getBoundingClientRect()
    const y = Math.min(rect.height, Math.max(0, e.clientY - rect.top))
    return viewport.top - (y / rect.height) * span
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
      moved.current = Date.now()
      commit(snapPrice(symbol, priceAt(e)))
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
        moved.current = Date.now()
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
          openEdit(g.key)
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
                  onClick={(e) => {
                    // a drag ends with a click too: only a plain click opens the panel
                    if (Date.now() - moved.current > 300) openPanel(e)
                  }}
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
