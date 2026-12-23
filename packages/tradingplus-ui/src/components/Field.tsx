import { useEffect, useRef, useState } from 'react'
import type { InputHTMLAttributes } from 'react'
import { createPortal } from 'react-dom'
import { placePopup, triggerAxis } from './placePopup'

// Single source of truth for every text-like control in the app (inputs, textarea, date, dropdown trigger).
const BASE =
  'rounded-md border bg-bg text-fg outline-none placeholder:text-muted disabled:opacity-40 '
const IDLE = 'border-border hover:border-border2 focus:border-accent '
const OPEN = 'border-accent '

// the look lives in styles.css (@utility ghost-btn)
export const GHOST_BTN = 'ghost-btn'

/** THE on/off switch of the app (accent when on). */
export function Toggle({
  on,
  onChange,
  label
}: {
  on: boolean
  onChange: (v: boolean) => void
  label: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={
        'relative h-[22px] w-10 shrink-0 rounded-full transition-colors duration-200 ' +
        (on ? 'bg-accent' : 'bg-border2')
      }
    >
      <span
        className={
          'absolute top-[3px] h-4 w-4 rounded-full transition-all duration-200 ' +
          (on ? 'bg-on-accent' : 'bg-bg')
        }
        style={{ left: on ? 21 : 3 }}
      />
    </button>
  )
}

export function fieldCls(dense = false): string {
  return BASE + IDLE + (dense ? 'h-7 px-2 text-[11px]' : 'h-9 px-2.5 text-xs')
}

/** Full-width text control class (the shared form field). */
export const fieldFull = (dense = false): string => 'w-full ' + fieldCls(dense)

export function areaCls(dense = false): string {
  return BASE + IDLE + (dense ? 'px-2 py-1.5 text-[11px] ' : 'px-2.5 py-2 text-xs ')
}

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { dense?: boolean }

export function TextField({
  dense,
  className = '',
  secret,
  ...rest
}: InputProps & { secret?: boolean }) {
  return (
    <input
      type={secret ? 'password' : 'text'}
      {...rest}
      className={fieldCls(dense) + ' ' + className}
    />
  )
}

/** ArrowUp / ArrowDown stepping (Shift = 10x) for decimal text inputs; never goes below 0. */
export function stepKeys(
  value: string,
  step: number,
  set: (v: string) => void,
  // prices: land on the tick grid (an off-grid value first moves to the next tick in that direction)
  snap = false,
  // lowest value the arrow keys reach
  min = 0
) {
  return (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault()
    const n = e.shiftKey ? 10 : 1
    const up = e.key === 'ArrowUp'
    const cur = Number(value) || 0
    let next: number
    if (snap && step > 0) {
      const k = cur / step
      next = (up ? Math.floor(k + 1e-9) + n : Math.ceil(k - 1e-9) - n) * step
    } else next = cur + (up ? step : -step) * n
    set(String(Math.max(min, Number(next.toFixed(8)))))
  }
}

export function NumberField({ dense, className = '', ...rest }: InputProps) {
  return <input type="number" {...rest} className={fieldCls(dense) + ' ' + className} />
}

const pad = (n: number) => String(n).padStart(2, '0')
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
]
const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
const POP_W = 248
const POP_H = 360

type Kind = 'date' | 'time' | 'datetime'
interface Parts {
  y: number
  m: number
  d: number
  hh: number
  mm: number
}

function parse(value: string): Parts {
  const now = new Date()
  const p: Parts = {
    y: now.getFullYear(),
    m: now.getMonth(),
    d: now.getDate(),
    hh: now.getHours(),
    mm: now.getMinutes()
  }
  const dt = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(value)
  if (dt) {
    p.y = Number(dt[1])
    p.m = Number(dt[2]) - 1
    p.d = Number(dt[3])
    if (dt[4]) {
      p.hh = Number(dt[4])
      p.mm = Number(dt[5])
    }
    return p
  }
  const tm = /^(\d{2}):(\d{2})/.exec(value)
  if (tm) {
    p.hh = Number(tm[1])
    p.mm = Number(tm[2])
  }
  return p
}

function format(kind: Kind, p: Parts): string {
  const date = p.y + '-' + pad(p.m + 1) + '-' + pad(p.d)
  const time = pad(p.hh) + ':' + pad(p.mm)
  return kind === 'date' ? date : kind === 'time' ? time : date + 'T' + time
}

function shown(kind: Kind, value: string): string {
  if (!value) return ''
  const p = parse(value)
  const date = p.y + '-' + pad(p.m + 1) + '-' + pad(p.d)
  const time = pad(p.hh) + ':' + pad(p.mm)
  return kind === 'date' ? date : kind === 'time' ? time : date + '  ' + time
}

interface DateFieldProps {
  // 'YYYY-MM-DD' | 'HH:mm' | 'YYYY-MM-DDTHH:mm' (same strings the native inputs used)
  value: string
  onChange: (value: string) => void
  kind?: Kind
  dense?: boolean
  className?: string
  placeholder?: string
}

/** Themed date / time / date-time picker: same trigger box as TextField, calendar popover like ColorPopover. */
export function DateField({
  value,
  onChange,
  kind = 'datetime',
  dense,
  className = '',
  placeholder
}: DateFieldProps) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  const [view, setView] = useState({ y: 0, m: 0 })
  const btnRef = useRef<HTMLButtonElement>(null)
  const popRef = useRef<HTMLDivElement>(null)
  const cur = parse(value)
  const hasDate = kind !== 'time'
  const hasTime = kind !== 'date'

  useEffect(() => {
    if (!pos) return
    const down = (e: MouseEvent) => {
      const t = e.target as Node
      if (popRef.current?.contains(t) || btnRef.current?.contains(t)) return
      setPos(null)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation()
        setPos(null)
      }
    }
    window.addEventListener('mousedown', down)
    window.addEventListener('keydown', key, true)
    return () => {
      window.removeEventListener('mousedown', down)
      window.removeEventListener('keydown', key, true)
    }
  }, [pos])

  const toggle = () => {
    if (pos) return setPos(null)
    const r = btnRef.current?.getBoundingClientRect()
    if (!r) return
    setView({ y: cur.y, m: cur.m })
    const p = placePopup(r, POP_W, POP_H, 4, triggerAxis(btnRef.current))
    setPos({ x: p.x, y: p.y })
  }

  const emit = (patch: Partial<Parts>) => onChange(format(kind, { ...cur, ...patch }))
  const shift = (delta: number) =>
    setView((v) => {
      const d = new Date(v.y, v.m + delta, 1)
      return { y: d.getFullYear(), m: d.getMonth() }
    })

  const first = new Date(view.y, view.m, 1)
  const lead = (first.getDay() + 6) % 7
  const total = new Date(view.y, view.m + 1, 0).getDate()
  const cells: (number | null)[] = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: total }, (_, i) => i + 1)
  ]
  const now = new Date()
  const isToday = (d: number) =>
    now.getFullYear() === view.y && now.getMonth() === view.m && now.getDate() === d
  const isSel = (d: number) => !!value && cur.y === view.y && cur.m === view.m && cur.d === d

  const timeBox =
    'h-8 w-14 rounded-md border border-border bg-bg text-center text-xs text-fg outline-none hover:border-border2 focus:border-accent'
  const setNum = (raw: string, max: number, key: 'hh' | 'mm') => {
    const n = Number(raw)
    if (Number.isFinite(n)) emit({ [key]: Math.min(max, Math.max(0, Math.floor(n))) })
  }

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={toggle}
        className={
          BASE +
          (pos ? OPEN : IDLE) +
          'flex cursor-pointer items-center justify-between gap-2 text-left ' +
          (dense ? 'h-7 px-2 text-[11px] ' : 'h-9 px-2.5 text-xs ') +
          className
        }
      >
        <span className={'truncate ' + (value ? '' : 'text-muted')}>
          {shown(kind, value) || placeholder || ''}
        </span>
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          className="shrink-0 text-muted"
          aria-hidden="true"
        >
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <path d="M16 2v4M8 2v4M3 10h18" />
        </svg>
      </button>
      {pos &&
        createPortal(
          <div
            ref={popRef}
            className="fixed z-[var(--z-field-pop)] rounded-lg border border-border bg-bg p-3 op-shadow-pop"
            style={{ left: pos.x, top: pos.y, width: POP_W }}
          >
            {hasDate && (
              <>
                <div className="mb-2 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => shift(-1)}
                    className="icon-btn h-7 w-7 text-fg"
                  >
                    ‹
                  </button>
                  <span className="text-xs font-semibold text-strong">
                    {MONTHS[view.m]} {view.y}
                  </span>
                  <button
                    type="button"
                    onClick={() => shift(1)}
                    className="icon-btn h-7 w-7 text-fg"
                  >
                    ›
                  </button>
                </div>
                <div className="grid grid-cols-7 gap-0.5 text-center text-[11px] text-muted">
                  {DAYS.map((d) => (
                    <span key={d} className="py-1">
                      {d}
                    </span>
                  ))}
                  {cells.map((d, i) =>
                    d === null ? (
                      <span key={i} />
                    ) : (
                      <button
                        key={i}
                        type="button"
                        onClick={() => emit({ y: view.y, m: view.m, d })}
                        className={
                          'h-8 rounded-md text-xs ' +
                          (isSel(d)
                            ? 'bg-fg font-semibold text-bg'
                            : 'text-fg hover:bg-border ' +
                              (isToday(d) ? 'border border-border2' : ''))
                        }
                      >
                        {d}
                      </button>
                    )
                  )}
                </div>
              </>
            )}
            {hasTime && (
              <div
                className={
                  'flex items-center gap-2 ' + (hasDate ? 'mt-3 border-t border-border pt-3' : '')
                }
              >
                <input
                  type="number"
                  min={0}
                  max={23}
                  value={pad(cur.hh)}
                  onChange={(e) => setNum(e.target.value, 23, 'hh')}
                  className={timeBox}
                />
                <span className="text-muted">:</span>
                <input
                  type="number"
                  min={0}
                  max={59}
                  value={pad(cur.mm)}
                  onChange={(e) => setNum(e.target.value, 59, 'mm')}
                  className={timeBox}
                />
                <button
                  type="button"
                  onClick={() => {
                    const n = new Date()
                    onChange(
                      format(kind, {
                        y: n.getFullYear(),
                        m: n.getMonth(),
                        d: n.getDate(),
                        hh: n.getHours(),
                        mm: n.getMinutes()
                      })
                    )
                  }}
                  className="ms-auto h-8 rounded-md border border-border px-3 text-xs text-fg hover:border-border2 hover:bg-border"
                >
                  Now
                </button>
              </div>
            )}
          </div>,
          document.body
        )}
    </>
  )
}
