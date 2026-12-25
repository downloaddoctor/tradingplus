import { useEffect, useState } from 'react'
import { TextField } from './Field'
import { Icon } from './Icon'
import { Popup, PopupItem } from './Popup'
import { Card, Timeline } from './TradeCard'
import { pnlOf, useAccount } from '../trading/tradingLayer'
import { Modal } from './Modal'
import { tradeToast } from '../alerts/toastBuilders'
import type { ClosedItem, DroppedItem, OpenItem, PendingItem } from '../trading/tradingApi'
import type { Order } from '../trading/tradingApi'

import {
  stamp,
  r2,
  qty,
  num,
  money,
  percent,
  tone,
  sideColor,
  sideName,
  dayKey,
  dayTitle
} from './ordersFormat'
import { PerformanceDialog } from './PerformanceDialog'

type Tab = 'open' | 'pending' | 'closed'
type SortKey = 'pnl' | 'pct' | 'value' | 'time' | 'sym'

const SORTS: [SortKey, string, string][] = [
  ['pnl', 'P&L', 'circle-dollar-sign'],
  ['pct', 'Return %', 'percent'],
  ['value', 'Value', 'layers'],
  ['time', 'Latest', 'history'],
  ['sym', 'Name A-Z', 'arrow-down-a-z']
]

interface Props {
  // symbol of the chart, in the same form as the account's order symbols
  active: string
  onGo: (o: Order) => void
}

/** Orders of the account in the surrounding AccountScope (paper, live or imported alike). */
export function AccountOrders(p: Props) {
  return <OrdersPanel {...p} />
}

export function AccountPerformance({ onClose }: { onClose: () => void }) {
  return <PerformanceDialog data={useAccount().data} onClose={onClose} />
}

/** Every account: Open / Pending / Closed tabs, one card per position, order or trade; closed trades grouped by day with the day's P&L. */
function OrdersPanel({ active, onGo }: Props) {
  const { data, summary } = useAccount()
  const { floating, ready } = summary
  const [tab, setTab] = useState<Tab>('open')
  const setView = data.setView
  useEffect(() => setView?.(tab), [tab, setView])
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'pnl', dir: -1 })
  const [sortMenu, setSortMenu] = useState(false)
  const needle = q.trim().toUpperCase()
  const [px, setPx] = useState<Record<string, string>>({})
  const [cancel, setCancel] = useState<PendingItem | null>(null)
  const [closing, setClosing] = useState<OpenItem | null>(null)
  const [failed, setFailed] = useState('')

  const go = (o: Order) => {
    if (!o.sym.startsWith('#')) onGo(o)
  }
  const goTo = (sym: string, side: 'BUY' | 'SELL', size: number, price: number, time: number) =>
    go({
      id: 'go|' + sym,
      sym,
      side,
      qty: size,
      price,
      time: time || Math.floor(Date.now() / 1000)
    })
  const drop = async (p: PendingItem) => {
    setCancel(null)
    try {
      await p.cancel()
      tradeToast({
        kind: 'cancelled',
        title: 'Order cancelled on',
        symbol: p.sym,
        side: p.side ?? undefined,
        detail: p.name
      })
      setFailed('')
    } catch (e) {
      setFailed((e as Error).message)
    }
  }

  const hit = (x: { sym: string; name: string }) =>
    !needle || (x.name + ' ' + x.sym).toUpperCase().includes(needle)
  function sorted<T extends { name: string }>(list: T[], keyOf: (x: T) => number | null): T[] {
    return [...list].sort((a, b) => {
      if (sort.key === 'sym') return a.name.localeCompare(b.name) * sort.dir
      const x = keyOf(a)
      const y = keyOf(b)
      // missing values always last
      if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1
      return (x - y) * sort.dir || a.name.localeCompare(b.name)
    })
  }
  const open =
    tab === 'open'
      ? sorted(data.open.filter(hit), (p) => {
          const pnl = pnlOf(p)
          if (sort.key === 'time') return p.time
          if (sort.key === 'value') return p.ltp === null ? null : Math.abs(p.net) * p.ltp * p.mult
          if (sort.key === 'pct')
            return pnl === null ? null : pnl / (Math.abs(p.net) * p.avg * p.mult || 1)
          return pnl
        })
      : []
  const pending = tab === 'pending' ? sorted(data.pending.filter(hit), () => null) : []
  // a new key starts in its natural direction (names A-Z, numbers high to low); the button flips it
  const sortBy = (key: SortKey) => {
    setSort({ key, dir: key === 'sym' ? 1 : -1 })
    setSortMenu(false)
  }
  const [, sortLabel, sortIcon] = SORTS.find(([k]) => k === sort.key) ?? SORTS[0]
  const flipSort = () => setSort((s) => ({ ...s, dir: s.dir === 1 ? -1 : 1 }))
  const days: { key: string; items: (ClosedItem | DroppedItem)[]; pnl: number }[] = []
  if (tab === 'closed') {
    const byTime = sort.key === 'time' ? -sort.dir : 1
    const ended: (ClosedItem | DroppedItem)[] = [...data.closed, ...(data.dropped ?? [])]
    for (const t of ended.filter(hit).sort((a, b) => (b.time - a.time) * byTime)) {
      const key = dayKey(t.time)
      let g = days[days.length - 1]
      if (!g || g.key !== key) {
        g = { key, items: [], pnl: 0 }
        days.push(g)
      }
      g.items.push(t)
      g.pnl += 'pnl' in t ? t.pnl : 0
    }
  }

  // inside a day the trades follow the chosen sort (Latest keeps them in time order)
  if (sort.key !== 'time')
    for (const g of days)
      g.items = sorted(g.items, (t: ClosedItem | DroppedItem) =>
        !('pnl' in t)
          ? 0
          : sort.key === 'pct'
            ? t.pnl / (t.entry * t.qty || 1)
            : sort.key === 'value'
              ? t.entry * t.qty
              : t.pnl
      )

  const tabs: [Tab, string][] = [
    ['open', 'Open'],
    ['pending', 'Pending'],
    ['closed', 'Closed']
  ]
  const error = failed || data.error
  const shown = open.length + pending.length + days.length

  return (
    <div className="flex w-full min-w-0 flex-1 flex-col">
      <div className="sticky top-0 z-[var(--z-chart-base)] bg-bg pb-2">
        <div className={'flex shrink-0 border-b border-border'}>
          {tabs.map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setTab(k)
                // closed trades read newest first; positions and orders by P&L
                setSort({ key: k === 'closed' ? 'time' : 'pnl', dir: -1 })
              }}
              className={
                'flex-1 border-b-2 py-2 text-sm font-medium ' +
                (tab === k
                  ? 'border-strong text-strong'
                  : 'border-transparent hover:text-fg text-muted')
              }
            >
              {label}
            </button>
          ))}
        </div>

        {error && <p className="shrink-0 text-xs text-down">{error}</p>}

        {
          <div className="flex shrink-0 items-center gap-1.5 py-2">
            <div className="relative min-w-0 flex-1">
              <Icon
                name="search"
                size={14}
                className={
                  'pointer-events-none absolute start-2 top-1/2 -translate-y-1/2 text-muted'
                }
              />
              <TextField
                dense
                className="w-full !ps-7"
                placeholder="Filter symbol"
                aria-label="Filter symbol"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
            <div className="relative shrink-0">
              <button
                type="button"
                title={'Sort by ' + sortLabel}
                aria-label={'Sort by ' + sortLabel}
                aria-haspopup="menu"
                aria-expanded={sortMenu}
                onClick={() => setSortMenu((v) => !v)}
                className={'icon-btn h-7 w-7 border border-border text-fg'}
              >
                <Icon name={sortIcon} size={14} />
              </button>
              {sortMenu && (
                <Popup
                  onClose={() => setSortMenu(false)}
                  className="end-0 top-full z-[var(--z-menu)] mt-1 w-40"
                >
                  {SORTS.map(([k, label, icon]) => (
                    <PopupItem
                      key={k}
                      active={sort.key === k}
                      icon={<Icon name={icon} size={14} />}
                      onClick={() => sortBy(k)}
                    >
                      {label}
                    </PopupItem>
                  ))}
                </Popup>
              )}
            </div>
            <button
              type="button"
              title={sort.dir === 1 ? 'Ascending' : 'Descending'}
              aria-label={
                sort.dir === 1
                  ? 'Ascending, click for descending'
                  : 'Descending, click for ascending'
              }
              onClick={flipSort}
              className={'icon-btn h-7 w-7 shrink-0 border border-border text-fg'}
            >
              <Icon
                name={sort.dir === 1 ? 'arrow-up-narrow-wide' : 'arrow-down-wide-narrow'}
                size={14}
              />
            </button>
          </div>
        }
      </div>

      <div className="flex flex-col gap-2">
        {tab === 'open' && data.open.length > 0 && (
          <div className="flex items-baseline justify-between px-1 text-xs">
            <span className="text-muted">Total P/L</span>
            <span className="font-mono text-sm font-semibold" style={{ color: tone(floating) }}>
              {ready ? money(floating) : '...'}
            </span>
          </div>
        )}
        {open.map((p) => {
          const pnl = pnlOf(p)
          const cost = Math.abs(p.net) * p.avg * p.mult
          const typed = Number(px[p.sym])
          const proj = typed > 0 ? (typed - p.avg) * p.net * p.mult : null
          const side = p.net > 0 ? 'BUY' : 'SELL'
          return (
            <Card
              key={'open|' + p.sym}
              name={p.name}
              title={'Open ' + p.name + ' on the chart'}
              highlight={p.sym === active}
              right={pnl === null ? '...' : money(pnl)}
              rightColor={pnl === null ? undefined : tone(pnl)}
              action={
                <>
                  <span style={{ color: sideColor(side) }}>
                    {p.net > 0 ? 'Long' : 'Short'} {qty(p.net)}
                  </span>{' '}
                  at {num(p.avg)}
                </>
              }
              subRight={pnl === null || !cost ? '' : percent((pnl / cost) * 100)}
              subColor={pnl === null ? undefined : tone(pnl)}
              stats={[
                ['Qty', qty(p.net)],
                ['Avg', num(p.avg)],
                ['LTP', p.ltp === null ? '...' : num(p.ltp)],
                ['Value', p.ltp === null ? '...' : num(r2(Math.abs(p.net) * p.ltp * p.mult))]
              ]}

              onOpen={() => {
                data.loadTrades?.()
                goTo(p.sym, side, Math.abs(p.net), p.avg, p.time)
              }}
              pinned={
                data.closeAt && p.sym === active ? (
                  <div className={'border-t px-3 pb-3 pt-2 border-border'}>
                    <div className="mb-1 flex items-center justify-between text-[11px]">
                      <span className="text-muted">Close position at</span>
                      <span
                        className="truncate font-mono"
                        style={{ color: proj === null ? undefined : tone(proj) }}
                        title="P&L if closed at this price"
                      >
                        {proj === null ? '' : money(proj)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <TextField
                        dense
                        className="min-w-0 flex-1 font-mono"
                        placeholder="Price"
                        inputMode="decimal"
                        aria-label={'Close ' + p.name + ' at price'}
                        value={px[p.sym] ?? ''}
                        onChange={(e) => setPx((c) => ({ ...c, [p.sym]: e.target.value }))}
                      />
                      <button
                        type="button"
                        disabled={!(typed > 0)}
                        title="Save a closing order at this price"
                        onClick={() => {
                          data.closeAt?.(p, typed)
                          setPx((c) => ({ ...c, [p.sym]: '' }))
                        }}
                        className="action-btn"
                      >
                        Close
                      </button>
                    </div>
                  </div>
                ) : undefined
              }
            >
              {(p.note || data.closeNow) && (
                <div
                  className={
                    'flex items-center justify-between gap-2 border-t px-3 py-2 border-border'
                  }
                >
                  <span className={'text-[11px] text-muted'}>{p.note}</span>
                  {data.closeNow && (
                    <button
                      type="button"
                      disabled={p.ltp === null}
                      onClick={() => (data.confirmCancel ? setClosing(p) : data.closeNow?.(p))}
                      className="action-btn"
                    >
                      Close position
                    </button>
                  )}
                </div>
              )}
              {p.list.map((o) => {
                const gain =
                  p.ltp === null
                    ? null
                    : (o.side === 'BUY' ? p.ltp - o.price : o.price - p.ltp) * o.qty * p.mult
                return (
                  <button
                    key={o.id}
                    type="button"
                    title={'Go to ' + p.name + ' ' + stamp(o.time)}
                    onClick={() => go(o)}
                    className={
                      'block w-full border-t border-border px-3 py-2 text-start font-mono text-[11px] hover:bg-border'
                    }
                  >
                    <span className="flex justify-between gap-2">
                      <span className={'min-w-0 truncate text-fg'}>
                        <span className="font-semibold" style={{ color: sideColor(o.side) }}>
                          {sideName(o.side)}
                        </span>{' '}
                        {qty(o.qty)} at {num(o.price)}
                      </span>
                      <span
                        className="shrink-0"
                        style={{ color: gain === null ? undefined : tone(gain) }}
                        title="P&L against the latest price"
                      >
                        {gain === null ? '' : money(gain)}
                      </span>
                    </span>
                    <span className={'block text-muted'}>
                      {stamp(o.time)}
                      {o.manual && (
                        <span
                          role="button"
                          title="Remove this manual order"
                          className="ms-2 cursor-pointer text-down"
                          onClick={(e) => {
                            e.stopPropagation()
                            data.removeOrder?.(o.id)
                          }}
                        >
                          · manual ✕
                        </span>
                      )}
                      {o.orig && ' · orig ' + qty(o.orig.qty) + ' @ ' + num(o.orig.price)}
                    </span>
                  </button>
                )
              })}
            </Card>
          )
        })}
        {pending.map((o) => (
          <Card
            key={'pending|' + o.id}
            name={o.name}
            highlight={o.sym === active}
            right="Pending"
            action={
              <>
                {o.side && <span style={{ color: sideColor(o.side) }}>{sideName(o.side)} </span>}
                {o.text}
                {o.price === null ? '' : ' at ' + num(o.price)}
              </>
            }
            subRight={o.ltp === null ? '' : num(o.ltp)}
            footLeft={o.detail}
          >
            {o.log && o.log.length > 0 && <Timeline events={o.log} />}
            <div className={'flex justify-end gap-2 border-t px-3 py-2 border-border'}>
              <button
                type="button"
                onClick={() => goTo(o.sym, o.side ?? 'BUY', 0, o.price ?? 0, 0)}
                className="action-btn"
              >
                Open chart
              </button>
              <button
                type="button"
                onClick={() => (data.confirmCancel ? setCancel(o) : void drop(o))}
                className="action-btn"
              >
                Cancel order
              </button>
            </div>
          </Card>
        ))}
        {days.map((g) => (
          <div key={g.key} className="flex shrink-0 flex-col gap-2">
            <div className="flex items-baseline justify-between gap-2 px-1 pt-1 text-xs">
              <span className={'min-w-0 truncate text-muted'}>{dayTitle(g.key)}</span>
              <span className="shrink-0 font-mono font-semibold" style={{ color: tone(g.pnl) }}>
                {money(g.pnl)}
              </span>
            </div>
            {g.items.map((t) =>
              'status' in t ? (
                <Card
                  key={'dropped|' + t.id}
                  name={t.name}
                  title={stamp(t.time)}
                  highlight={t.sym === active}
                  right={t.status}
                  subRight=""
                  action={
                    <>
                      <span style={{ color: sideColor(t.side) }}>{sideName(t.side)} </span>
                      {t.text}
                      {t.price === null ? '' : ' at ' + num(t.price)}
                    </>
                  }
                  onOpen={() => goTo(t.sym, t.side, 0, t.price ?? 0, 0)}
                >
                  {t.log && t.log.length > 0 ? <Timeline events={t.log} /> : null}
                </Card>
              ) : (
                <Card
                  key={'closed|' + t.id}
                  name={t.name}
                  title={stamp(t.time)}
                  right={money(t.pnl)}
                  rightColor={tone(t.pnl)}
                  action={
                    <>
                      <span style={{ color: sideColor(t.side) }}>
                        {sideName(t.side)} {qty(t.qty)}
                      </span>{' '}
                      at {num(t.entry)}
                    </>
                  }
                  subRight={num(t.exit)}
                  onOpen={() =>
                    goTo(t.sym, t.side === 'BUY' ? 'SELL' : 'BUY', t.qty, t.exit, t.time)
                  }
                >
                  {t.log && t.log.length > 0 ? <Timeline events={t.log} /> : null}
                </Card>
              )
            )}
          </div>
        ))}
        {shown === 0 && (
          <p className={'py-6 text-center text-sm text-muted'}>
            {data.loading
              ? 'Loading...'
              : data.open.length + data.pending.length + data.closed.length === 0
                ? data.empty
                : 'Nothing here.'}
          </p>
        )}
      </div>

      {closing && (
        <Modal
          title="Close position"
          onClose={() => setClosing(null)}
          onCancel={() => setClosing(null)}
          onOk={() => {
            const item = closing
            setClosing(null)
            data.closeNow?.(item)
          }}
          okLabel="Close at market"
          danger
          width="w-80"
          align="center"
        >
          <p className={'text-sm text-fg'}>
            Close {qty(closing.net)} {closing.name} at market?
          </p>
        </Modal>
      )}
      {cancel && (
        <Modal
          title="Cancel order"
          onClose={() => setCancel(null)}
          onCancel={() => setCancel(null)}
          onOk={() => void drop(cancel)}
          okLabel="Cancel order"
          danger
          width="w-80"
          align="center"
        >
          <p className={'text-sm text-fg'}>
            {cancel.name} · {cancel.side} {cancel.text}
          </p>
        </Modal>
      )}
    </div>
  )
}
