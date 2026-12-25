import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Icon } from './Icon'
import { stepKeys, TextField, Toggle } from './Field'
import { SizeField } from './SizeField'
import { LABEL_CLS, mix, sideColor } from './uniform'
import { group as fmt } from '../format/format'
import { contractOf, isIndianSym } from '../trading/tradingApi'
import { snapPrice, useOrderRules } from '../trading/tradingApi'
import { useAdapter } from '../trading/tradingLayer'
import { estimateCharges } from '../trading/tradingApi'
import type { Segment } from '../trading/tradingApi'
import { instrumentLabel } from '@tradingplus/data-adapters'
import type { BrokerMargin } from '../trading/tradingApi'
import { useTradeSettings } from '../trading/tradingApi'
import type { OrderType, Ticket } from '../trading/tradingApi'
import type { Side } from '../trading/tradingApi'

// the quote feed carries a single last price (no bid / ask), so buy and sell are the same price
const SPREAD = 0
const TYPES: OrderType[] = ['MARKET', 'LIMIT', 'STOP']
const FIELD =
  'flex h-[38px] items-center gap-2 rounded-lg border border-border bg-bg px-3 text-sm text-strong transition-colors focus-within:border-[color:var(--side)]'
const INNER =
  'min-w-0 flex-1 !h-auto !border-0 !bg-transparent !px-0 text-sm font-medium !outline-none'
const LABEL = LABEL_CLS
const CARD = 'space-y-1.5 rounded-xl border border-border bg-raised px-3 py-2.5 text-[13px]'

const round2 = (n: number) => Math.round(n * 100) / 100
const num = (v: string) => (v === '' ? NaN : Number(v))

function Row({
  label,
  value,
  unit,
  color,
  strong
}: {
  label: string
  value: string
  unit?: string
  color?: string
  strong?: boolean
}) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-fg2">{label}</span>
      <span
        className={'tabular-nums ' + (strong ? 'text-sm font-semibold' : '') + ' text-strong'}
        style={color ? { color } : undefined}
      >
        {value}
        {unit && <span className="ms-1 text-[10px] text-muted">{unit}</span>}
      </span>
    </div>
  )
}

interface Props {
  name: string
  sym: string
  ticket: Ticket
  ltp: number | null
  live: boolean
  // real account that asks to confirm: the button says Review
  review: boolean
  patch: (p: Partial<Ticket>) => void
  setQty: (v: string) => void
  toggleLevel: (k: 'sl' | 'tp') => void
  onSubmit: () => void
  blocked: string | null
  error: string | null
  extras: ReactNode
  // fills the side column; false = floating card on the chart (full screen)
  docked: boolean
}

/** The order panel. Header with the last price, side tiles, order type tabs, size, one summary card, exits and a pinned submit button. Esc closes it (TradeWidget). */
export function OrderPanel(p: Props) {
  const { ticket, ltp, live } = p
  const [exitsOpen, setExitsOpen] = useState(true)
  const [ticksFirst, setTicksFirst] = useState({ tp: false, sl: false })

  const side = ticket.side
  // editing a live order or position: side and product are fixed, a position keeps only its exits
  const edit = ticket.edit
  const color = sideColor(side)
  const indian = isIndianSym(p.sym)
  const ccy = indian ? 'INR' : 'USD'
  const rules = useOrderRules(p.sym)
  // some brokers send orders without stop loss / target
  const adapter = useAdapter()
  const noExits = !adapter.exits(p.sym)
  const contract = contractOf(p.sym)
  const derivative = contract?.derivative ?? false
  const option =
    derivative && /(?:^|[^A-Za-z_])(CE|PE)(?![A-Za-z0-9_])/.test(instrumentLabel(p.sym))
  // the rates are NSE / BSE ones: none for commodity and currency contracts
  const rated = contract?.charges ?? indian
  const segment: Segment = derivative
    ? option
      ? 'option'
      : 'future'
    : ticket.product === 'I'
      ? 'intraday'
      : 'delivery'
  const brokerage = useTradeSettings((s) => s.brokerage)
  const whole = true
  // smallest order size and step: one lot, always a whole number of units
  const minQty = rules.lot
  const ref = ticket.type === 'MARKET' ? ltp : (ticket.price ?? null)
  const qty = ticket.qty
  const value = ref !== null && Number.isFinite(qty) ? qty * ref : null
  const typeIdx = TYPES.indexOf(ticket.type)

  // the account tells margin, leverage and charges of this exact order (per symbol, from the broker): asked again shortly after every change
  const [brokerMargin, setBrokerMargin] = useState<BrokerMargin | null>(null)
  // leverage of this symbol from the last answer, kept while the next one is on its way
  const [levBySym, setLevBySym] = useState<Record<string, number>>({})
  const [drag, setDrag] = useState<number | null>(null)
  const lev = levBySym[ticket.sym] ?? 1
  // the margin left from the last real answer, so the share modes can still turn typed text into a size
  const [lastAvailable, setLastAvailable] = useState(0)
  const available = brokerMargin?.available ?? lastAvailable
  const margin = value !== null ? value / lev : null
  const share = margin !== null && available > 0 ? (margin * 100) / available : 0
  const pct = drag ?? Math.min(100, Math.round(share))
  // every account is asked only for a real size: a zero size shows zero margin and charges, and no call is made
  const askMargin = (!live || adapter.label() !== '') && ref !== null && qty > 0
  useEffect(() => {
    if (!askMargin || ref === null) {
      setBrokerMargin(null)
      return
    }
    let stale = false
    const id = setTimeout(() => {
      void adapter.margin(ticket, ref).then((m) => {
        if (stale) return
        setBrokerMargin(m)
        if (m) setLastAvailable(m.available)
        const l = m?.leverage
        if (l && l >= 1) setLevBySym((x) => (x[ticket.sym] === l ? x : { ...x, [ticket.sym]: l }))
      })
    }, 400)
    return () => {
      stale = true
      clearTimeout(id)
    }
  }, [
    askMargin,
    ticket.sym,
    ticket.side,
    ticket.type,
    ticket.qty,
    ticket.price,
    ticket.product,
    ref
  ])
  const brokerOver = !!brokerMargin && brokerMargin.required > brokerMargin.available
  const over = brokerOver

  // the broker's own figure wins; the demo account simulates none, so it shows the estimate
  const estimate =
    rated && !brokerMargin && value !== null
      ? estimateCharges(segment, side, value, brokerage)
      : null

  const setQ = (n: number) => {
    // whole lots only, rounded down, never below one lot
    const lots = Number.isFinite(n) ? Math.max(1, Math.floor(n / minQty + 1e-9)) : 1
    const q = Math.round(lots * minQty * 1e8) / 1e8
    p.setQty(String(q))
    p.patch({ qty: q })
  }
  const fromMargin = (m: number) => {
    if (!ref || !(m >= 0)) return
    const q = (m * lev) / ref
    // rounded down so 100% never exceeds the available margin
    setQ(q)
  }
  const ticksOf = (k: 'sl' | 'tp') => {
    const v = ticket[k]
    return v === undefined || ref === null ? '' : String(Math.round(Math.abs(v - ref) / rules.tick))
  }
  const setTicks = (k: 'sl' | 'tp', t: number) => {
    if (ref === null || !(t >= 0)) return
    const away = (k === 'sl' ? -1 : 1) * (side === 'BUY' ? 1 : -1)
    p.patch({ [k]: snapPrice(p.sym, ref + away * t * rules.tick) })
  }
  // switching direction mirrors the exits around the entry, so they stay on the right side
  const pickSide = (s: Side) => {
    if (s === side || edit) return
    const flip = (v: number | undefined) =>
      v === undefined || ref === null || !Number.isFinite(v) ? v : snapPrice(p.sym, 2 * ref - v)
    p.patch({ side: s, sl: flip(ticket.sl), tp: flip(ticket.tp) })
  }

  // what the exits are worth at this size, and their ratio
  const reward =
    ticket.tp !== undefined && ref !== null && Number.isFinite(qty)
      ? Math.abs(ticket.tp - ref) * qty
      : null
  const risk =
    ticket.sl !== undefined && ref !== null && Number.isFinite(qty)
      ? Math.abs(ref - ticket.sl) * qty
      : null
  const ratio = reward !== null && risk !== null && risk > 0 ? reward / risk : null

  const tile = (s: Side) => {
    const on = side === s
    const c = sideColor(s)
    return (
      <button
        key={s}
        type="button"
        aria-pressed={on}
        onClick={() => pickSide(s)}
        disabled={!!edit}
        className={
          'relative px-4 py-2 transition-colors duration-200 ' +
          (s === 'BUY' ? 'text-end' : 'text-start')
        }
        style={{
          background: on ? mix(c, 55, 'var(--color-bg)') : 'var(--color-raised)',
          color: on ? 'var(--color-on-accent)' : 'var(--color-fg2)'
        }}
      >
        <span className="block text-xs font-bold uppercase tracking-wide opacity-80">
          {s === 'BUY' ? 'Buy' : 'Sell'}
        </span>
        <span className="mt-0.5 block text-[15px] font-semibold tabular-nums">
          {ltp === null ? '...' : fmt(ltp)}
        </span>
        {on && <span className="absolute inset-x-0 bottom-0 h-[3px]" style={{ background: c }} />}
      </button>
    )
  }

  const level = (k: 'tp' | 'sl') => {
    const on = ticket[k] !== undefined
    const flipped = ticksFirst[k]
    const dot = k === 'tp' ? 'var(--color-up)' : 'var(--color-orange)'
    const box =
      '!h-auto w-full min-w-0 !border-0 !bg-transparent !px-2 !text-sm font-medium !outline-none'
    const priceBox = (
      <TextField
        key="price"
        className={box + (flipped ? ' text-end' : '')}
        inputMode="decimal"
        aria-label={k === 'tp' ? 'Take profit price' : 'Stop loss price'}
        disabled={!on}
        value={Number.isFinite(ticket[k]) ? String(ticket[k]) : ''}
        onChange={(e) => p.patch({ [k]: num(e.target.value) })}
        onBlur={() => {
          const v = ticket[k]
          if (v !== undefined && Number.isFinite(v)) p.patch({ [k]: snapPrice(p.sym, v) })
        }}
        onKeyDown={stepKeys(
          String(ticket[k] ?? ''),
          rules.tick,
          (v) => p.patch({ [k]: num(v) }),
          true
        )}
      />
    )
    const ticksBox = (
      <div key="ticks" className="flex min-w-0 items-center">
        <TextField
          className={box + (flipped ? '' : ' text-end')}
          inputMode="numeric"
          aria-label={k === 'tp' ? 'Take profit ticks' : 'Stop loss ticks'}
          disabled={!on}
          value={ticksOf(k)}
          onKeyDown={stepKeys(ticksOf(k), 1, (v) => setTicks(k, num(v)))}
          onChange={(e) => setTicks(k, num(e.target.value))}
        />
        <span className="shrink-0 pe-2 text-[13px] text-fg2">ticks</span>
      </div>
    )
    return (
      <div key={k}>
        <div className="mb-2 flex items-center justify-between">
          <span className={LABEL}>
            <span className="h-2 w-2 rounded-full" style={{ background: dot }} />
            {k === 'tp' ? 'Take profit' : 'Stop loss'}
          </span>
          <Toggle
            on={on}
            onChange={() => p.toggleLevel(k)}
            label={k === 'tp' ? 'Take profit' : 'Stop loss'}
          />
        </div>
        <div
          className="grid h-[38px] grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-0.5 rounded-lg border bg-bg px-1 text-strong transition-[opacity,border-color] focus-within:border-[color:var(--side)]"
          style={{
            opacity: on ? 1 : 0.5,
            borderColor: on ? mix(dot, 45, 'var(--color-border)') : 'var(--color-border)'
          }}
        >
          {flipped ? ticksBox : priceBox}
          <button
            type="button"
            title="Swap"
            aria-label="Swap price and ticks"
            onClick={() => setTicksFirst((v) => ({ ...v, [k]: !v[k] }))}
            className="icon-btn h-7 w-7 text-muted hover:text-strong"
          >
            <Icon name="arrow-left-right" size={16} />
          </button>
          {flipped ? priceBox : ticksBox}
        </div>
      </div>
    )
  }

  const submitLabel =
    edit === 'position'
      ? 'Update exits'
      : edit
        ? 'Modify order'
        : (p.review ? 'Review ' : '') + (side === 'BUY' ? 'Buy' : 'Sell')
  const problem = p.blocked ?? p.error ?? (over ? 'Not enough available margin' : null)
  const rr = ratio === null ? null : Math.min(100, (1 / (1 + ratio)) * 100)

  return (
    <div
      role="dialog"
      aria-label={'Order ' + p.name}
      className={
        'flex flex-col overflow-hidden bg-bg ' +
        (p.docked
          ? 'min-h-0 w-full flex-1'
          : 'max-h-full w-[313px] grow rounded-xl border border-border op-shadow-panel')
      }
      style={{ ['--side' as string]: color }}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto scroll-area px-4 pb-4 pt-3.5">
        <div className="relative grid shrink-0 grid-cols-2 overflow-hidden rounded-xl">
          {tile('SELL')}
          {tile('BUY')}
          <span
            className="pointer-events-none absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 rounded-md border border-border bg-bg px-1.5 py-0.5 font-mono text-[10px] font-semibold text-strong"
            title="Ask minus bid"
          >
            {fmt(SPREAD)}
          </span>
        </div>

        <div>
          <div className="relative grid grid-cols-3">
            {TYPES.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() =>
                  p.patch({
                    type: t,
                    price:
                      t === 'MARKET'
                        ? ticket.price
                        : (ticket.price ?? (ltp ? snapPrice(p.sym, ltp) : undefined))
                  })
                }
                className="py-1.5 text-center text-sm font-semibold transition-colors"
                disabled={!!edit}
                style={{ color: ticket.type === t ? 'var(--color-strong)' : 'var(--color-fg2)' }}
              >
                {t[0] + t.slice(1).toLowerCase()}
              </button>
            ))}
          </div>
          <div className="relative mt-1 h-[3px] rounded-full bg-border2">
            <span
              className="absolute inset-y-0 w-1/3 rounded-full transition-transform duration-200 ease-out"
              style={{
                background: color,
                transform: 'translateX(' + typeIdx * 100 + '%)'
              }}
            />
          </div>
        </div>

        {ticket.type !== 'MARKET' && edit !== 'position' && (
          <div>
            <div className={LABEL + ' mb-2'}>
              {ticket.type === 'LIMIT' ? 'Limit price' : 'Stop price'}
            </div>
            <div className={FIELD}>
              <TextField
                className={INNER}
                inputMode="decimal"
                value={Number.isFinite(ticket.price) ? String(ticket.price) : ''}
                onChange={(e) => p.patch({ price: num(e.target.value) })}
                onBlur={() => {
                  const v = ticket.price
                  if (v !== undefined && Number.isFinite(v)) p.patch({ price: snapPrice(p.sym, v) })
                }}
                onKeyDown={stepKeys(
                  String(ticket.price ?? ''),
                  rules.tick,
                  (v) => p.patch({ price: num(v) }),
                  true
                )}
              />
              <button
                type="button"
                title="Use the market price"
                disabled={ltp === null}
                onClick={() => ltp !== null && p.patch({ price: snapPrice(p.sym, ltp) })}
                className="shrink-0 rounded-md bg-raised px-2 py-0.5 text-[11px] font-semibold text-fg2 hover:bg-border hover:text-strong disabled:opacity-40"
              >
                Last
              </button>
            </div>
          </div>
        )}

        <SizeField
          ccy={ccy}
          qty={qty}
          price={ref}
          sl={ticket.sl}
          lev={lev}
          available={available}
          live={live && !(available > 0)}
          whole={whole}
          step={minQty}
          min={minQty}
          onCommit={() => {
            setQ(qty)
          }}
          over={over}
          onQty={setQ}
          onUnitsText={(v) => {
            p.setQty(v)
            p.patch({ qty: num(v) })
          }}
          onNeedStop={() => p.toggleLevel('sl')}
          locked={edit === 'position'}
        />

        {(!live || available > 0) && edit !== 'position' && (
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className={LABEL}>Margin used</span>
              <span
                className="text-sm font-bold tabular-nums"
                style={{ color: over ? 'var(--color-down)' : 'var(--color-strong)' }}
              >
                {pct}%
              </span>
            </div>
            <div className="group relative h-5 touch-none overflow-hidden rounded-md bg-raised">
              <div
                className="absolute inset-y-0 left-0"
                style={{
                  width: pct + '%',
                  background:
                    'linear-gradient(90deg, ' +
                    mix(color, 8, 'var(--color-bg)') +
                    ', ' +
                    mix(color, 38, 'var(--color-bg)') +
                    ')'
                }}
              />
              {[25, 50, 75].map((s) => (
                <span
                  key={s}
                  className="absolute inset-y-1.5 w-px bg-border2"
                  style={{ left: s + '%' }}
                />
              ))}
              <span
                className="pointer-events-none absolute inset-y-1 w-[3px] -translate-x-1/2 rounded-full transition-transform duration-150 group-hover:scale-y-110 group-active:scale-x-150"
                style={{
                  left: 'clamp(4px, ' + pct + '%, calc(100% - 4px))',
                  background: color,
                  boxShadow: '0 0 10px ' + mix(color, 55)
                }}
              />
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={pct}
                aria-label="Share of available margin"
                onPointerUp={() => setDrag(null)}
                onPointerCancel={() => setDrag(null)}
                onKeyUp={() => setDrag(null)}
                onBlur={() => setDrag(null)}
                onChange={(e) => {
                  setDrag(Number(e.target.value))
                  fromMargin((available * Number(e.target.value)) / 100)
                }}
                className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
              />
            </div>
            <div className="mt-1 flex justify-between">
              {[0, 25, 50, 75, 100].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => fromMargin((available * s) / 100)}
                  className="rounded px-1.5 py-0.5 text-[11px] font-semibold tabular-nums transition-colors hover:text-strong"
                  style={{ color: pct === s ? color : 'var(--color-fg2)' }}
                >
                  {s}%
                </button>
              ))}
            </div>
          </div>
        )}

        {live && (
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-raised p-1">
            {(['I', 'D'] as const).map((pr) => (
              <button
                key={pr}
                type="button"
                onClick={() => p.patch({ product: pr })}
                disabled={!!edit}
                className={
                  'rounded-md py-1.5 text-xs font-semibold transition-colors ' +
                  (ticket.product === pr ? 'bg-border2 text-strong' : 'text-fg2')
                }
              >
                {pr === 'I' ? 'Intraday' : derivative ? 'Carry forward' : 'Delivery'}
              </button>
            ))}
          </div>
        )}

        <div className={CARD}>
          <Row
            label={
              'Trade value' +
              (brokerMargin?.leverage
                ? ' (' + Math.round(brokerMargin.leverage * 100) / 100 + 'x)'
                : '')
            }
            value={value === null ? '-' : fmt(value)}
            unit={ccy}
            strong
          />
          {brokerMargin && (
            <>
              <Row
                label="Margin required"
                value={fmt(brokerMargin.required)}
                unit={ccy}
                color={brokerOver ? 'var(--color-down)' : undefined}
              />
              <Row label="Available margin" value={fmt(brokerMargin.available)} unit={ccy} />
              <Row label="Charges" value={fmt(brokerMargin.charges)} />
            </>
          )}
          {!live && !brokerMargin && (
            <>
              <Row
                label="Margin required"
                value={margin === null ? '-' : fmt(margin)}
                unit={ccy}
                color={over ? 'var(--color-down)' : undefined}
              />
              <Row label="Available margin" value={fmt(available)} unit={ccy} />
            </>
          )}
          {estimate !== null && <Row label="Charges (estimate)" value={fmt(estimate)} />}
        </div>

        <div hidden={noExits}>
          <button
            type="button"
            aria-expanded={exitsOpen}
            onClick={() => setExitsOpen((v) => !v)}
            className="flex w-full items-center justify-between text-sm font-bold text-strong"
          >
            Exits
            <Icon
              name="chevron-up"
              size={16}
              className="transition-transform duration-200"
              style={{ transform: exitsOpen ? undefined : 'rotate(180deg)' }}
            />
          </button>
          <div
            className="grid transition-[grid-template-rows] duration-200 ease-out"
            style={{ gridTemplateRows: exitsOpen ? '1fr' : '0fr' }}
          >
            <div className="min-h-0 overflow-hidden">
              <div className="space-y-3.5 pt-3.5">
                {(['tp', 'sl'] as const).map((k) => level(k))}
                {(reward !== null || risk !== null) && (
                  <div className={CARD}>
                    {reward !== null && (
                      <Row label="Target gain" value={'+' + fmt(reward)} color="var(--color-up)" />
                    )}
                    {risk !== null && (
                      <Row label="Max loss" value={'-' + fmt(risk)} color="var(--color-down)" />
                    )}
                    {rr !== null && ratio !== null && (
                      <div className="pt-1">
                        <div className="flex h-1.5 overflow-hidden rounded-full">
                          <span style={{ width: rr + '%', background: 'var(--color-orange)' }} />
                          <span className="flex-1" style={{ background: 'var(--color-up)' }} />
                        </div>
                        <div className="mt-1.5 flex justify-between text-fg2">
                          <span>Risk / reward</span>
                          <span className="font-semibold text-strong">1 : {round2(ratio)}</span>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {p.extras}
      </div>

      <div className="shrink-0 space-y-2 border-t border-border bg-bg px-4 py-2.5">
        {problem && (
          <p className="text-xs" style={{ color: 'var(--color-down)' }}>
            {problem}
          </p>
        )}
        <button
          type="button"
          disabled={!!(p.blocked || p.error || brokerOver)}
          onClick={p.onSubmit}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-lg text-on-accent transition-[opacity,transform,filter] duration-150 hover:brightness-110 active:translate-y-px disabled:opacity-40"
          style={{
            background: 'linear-gradient(180deg, ' + mix(color, 88, 'white') + ', ' + color + ')',
            boxShadow: 'inset 0 1px 0 ' + mix('white', 30)
          }}
        >
          <span className="text-base font-extrabold uppercase tracking-wider">{submitLabel}</span>
          <span className="truncate text-sm font-semibold tabular-nums opacity-85">
            {Number.isFinite(qty) ? qty : '-'} {ticket.type.toLowerCase()}
          </span>
        </button>
      </div>
    </div>
  )
}
