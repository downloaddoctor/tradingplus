import { useRef, useState } from 'react'
import { Icon } from './Icon'
import { Popup, PopupItem } from './Popup'
import { stepKeys, TextField } from './Field'

type Mode = 'units' | 'margin' | 'pct' | 'riskCcy' | 'riskPct'

const MODES: Mode[] = ['units', 'margin', 'pct', 'riskCcy', 'riskPct']
const INFO: Partial<Record<Mode, string>> = {
  margin:
    'Margin (leverage is the same thing, set per symbol by the broker): funds set aside for the position, trade value / leverage',
  pct: 'Margin as a share of the available margin',
  riskCcy: 'Amount lost if the stop loss is hit',
  riskPct: 'Loss at the stop loss as a share of the available margin'
}
const TRIGGER = 'flex items-center gap-1 text-[13px] text-fg2 hover:text-strong'

interface Props {
  ccy: string
  qty: number
  // entry price and stop loss of the ticket
  price: number | null
  sl: number | undefined
  lev: number
  available: number
  // a live account has no known balance, so the share modes are hidden
  live: boolean
  // whole units only (live and Indian instruments)
  whole: boolean
  // units added by one arrow key press (the lot size)
  step: number
  // smallest order size (the lot)
  min: number
  // real size of one counted unit (0.01 for crypto)
  unit: number
  // the field was left: the caller puts an empty or too small size back to the minimum
  onCommit: () => void
  over: boolean
  onQty: (q: number) => void
  onUnitsText: (v: string) => void
  onNeedStop: () => void
  // the size cannot change (an open position keeps its quantity)
  locked?: boolean
}

/** Order size: the left box edits the mode named above it, the right chip shows the same size in a second mode. */
export function SizeField(p: Props) {
  const [main, setMain] = useState<Mode>('pct')
  const [alt, setAlt] = useState<Mode>('units')
  const [menu, setMenu] = useState<'main' | 'alt' | null>(null)
  const [text, setText] = useState<string | null>(null)
  const mainRef = useRef<HTMLButtonElement>(null)
  const altRef = useRef<HTMLButtonElement>(null)

  const modes = p.live ? MODES.filter((m) => m !== 'pct' && m !== 'riskPct') : MODES
  const primary = modes.includes(main) ? main : 'units'
  const secondary =
    modes.includes(alt) && alt !== primary ? alt : primary === 'units' ? 'margin' : 'units'

  const name = (m: Mode) =>
    ({
      units: 'Units',
      margin: p.ccy + ' margin',
      pct: '% balance',
      riskCcy: 'Risk ' + p.ccy,
      riskPct: 'Risk % balance'
    })[m]

  // how much of a mode one unit is worth; null when it cannot be worked out yet
  const perUnit = (m: Mode): number | null => {
    if (m === 'units') return 1
    if (!p.price) return null
    const margin = (p.price * p.unit) / p.lev
    if (m === 'margin') return margin
    if (m === 'pct') return p.available > 0 ? (margin * 100) / p.available : null
    const risk = p.sl === undefined ? 0 : Math.abs(p.price - p.sl) * p.unit
    if (!(risk > 0)) return null
    if (m === 'riskCcy') return risk
    return p.available > 0 ? (risk * 100) / p.available : null
  }
  const amount = (m: Mode): number | null => {
    const k = perUnit(m)
    return k === null || !Number.isFinite(p.qty) ? null : p.qty * k
  }
  const plain = (m: Mode) => {
    const v = amount(m)
    if (v === null) return ''
    return m === 'units' ? String(v) : v.toFixed(2)
  }
  const pretty = (m: Mode) => {
    const v = amount(m)
    if (v === null) return '∅'
    return v.toLocaleString('en-US', {
      minimumFractionDigits: m === 'units' ? 0 : 2,
      maximumFractionDigits: m === 'units' ? 4 : 2
    })
  }

  const edit = (raw: string) => {
    setText(raw)
    if (primary === 'units') return p.onUnitsText(raw)
    const k = perUnit(primary)
    const v = raw === '' ? NaN : Number(raw)
    if (k === null || !(v >= 0)) return
    const q = v / k
    // rounded down so 100% never exceeds the available margin
    p.onQty(q)
  }

  const pick = (m: Mode) => {
    if (menu === 'main') {
      if (m === secondary) setAlt(primary)
      setMain(m)
    } else {
      if (m === primary) setMain(secondary)
      setAlt(m)
    }
    if ((m === 'riskCcy' || m === 'riskPct') && p.sl === undefined) p.onNeedStop()
    setText(null)
    setMenu(null)
  }

  const list = (selected: Mode, values: boolean) => (
    <Popup
      anchorRef={menu === 'main' ? mainRef : altRef}
      onClose={() => setMenu(null)}
      className="w-56"
    >
      {modes.map((m) => (
        <PopupItem
          key={m}
          onClick={() => pick(m)}
          hint={values ? pretty(m) : undefined}
          className={'min-h-8 !text-[13px] ' + (m === selected ? '!bg-strong !text-bg' : '')}
        >
          <span>{name(m)}</span>
          {INFO[m] && (
            <span title={INFO[m]} className="flex shrink-0 items-center opacity-60">
              <Icon name="info" size={14} />
            </span>
          )}
        </PopupItem>
      ))}
    </Popup>
  )

  return (
    <div>
      <button
        ref={mainRef}
        type="button"
        onClick={() => setMenu((v) => (v === 'main' ? null : 'main'))}
        className={TRIGGER + ' mb-2'}
      >
        {name(primary)}
        <Icon name="chevron-down" size={14} />
      </button>
      {menu === 'main' && list(primary, false)}
      <div
        className={
          'grid h-[38px] grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-0.5 rounded-lg border border-border bg-bg px-1 focus-within:border-accent' +
          (p.over ? ' !border-down' : '')
        }
      >
        <TextField
          className="!h-auto w-full min-w-0 !border-0 !bg-transparent !px-2 !text-sm font-medium !outline-none"
          inputMode="decimal"
          aria-label={name(primary)}
          value={text ?? plain(primary)}
          onFocus={() => setText(plain(primary))}
          onBlur={() => {
            setText(null)
            p.onCommit()
          }}
          onChange={(e) => edit(e.target.value)}
          disabled={p.locked}
          onKeyDown={stepKeys(
            text ?? plain(primary),
            primary === 'units' ? p.step : 1,
            edit,
            false,
            primary === 'units' ? p.min : 0
          )}
        />
        <button
          type="button"
          title="Swap"
          aria-label="Swap size modes"
          onClick={() => {
            setMain(secondary)
            setAlt(primary)
            setText(null)
          }}
          className="icon-btn h-7 w-7 shrink-0 text-muted hover:text-strong"
        >
          <Icon name="arrow-left-right" size={16} />
        </button>
        <button
          ref={altRef}
          type="button"
          onClick={() => setMenu((v) => (v === 'alt' ? null : 'alt'))}
          title={pretty(secondary) + ' ' + name(secondary)}
          className="flex h-7 min-w-0 max-w-full items-center gap-0.5 justify-self-end whitespace-nowrap rounded-md bg-raised px-1 text-xs text-strong"
        >
          <span className="min-w-0 truncate">{pretty(secondary)}</span>
          <span className="shrink-0 text-[11px] text-fg2">
            {secondary === 'units' ? 'units' : name(secondary)}
          </span>
          <Icon name="chevron-down" size={12} className="shrink-0" />
        </button>
        {menu === 'alt' && list(secondary, true)}
      </div>
    </div>
  )
}
