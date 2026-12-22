import type { ReactNode } from 'react'
import { pnlColor } from './uniform'
import { f2, fmtStamp } from '../trading/format'
import type { Side } from '../script/strategyStats'

export const GREEN = pnlColor(1)
export const RED = pnlColor(-1)
export const MUTED = 'var(--color-muted)'
export const TEXT = 'var(--color-fg)'

export const fi = (n: number) => (Number.isFinite(n) ? String(Math.round(n)) : '—')
export const fq = (n: number) => String(Math.round(n * 100) / 100)
export const fx = (n: number) => (n === Infinity ? '∞' : Number.isFinite(n) ? f2(n) : '—')

export function fmtTime(sec: number | undefined): string {
  if (sec === undefined || !Number.isFinite(sec)) return '—'
  return fmtStamp(sec)
}

export function tfLabel(tf: number): string {
  if (tf % 86400 === 0) return tf / 86400 + 'D'
  if (tf % 3600 === 0) return tf / 3600 + 'h'
  if (tf % 60 === 0) return tf / 60 + 'm'
  return tf + 's'
}

export interface RowDef {
  label: string
  get: (s: Side) => number
  fmt: (n: number) => string
  signed?: boolean
  allOnly?: boolean
}

export function Chip({ children }: { children: ReactNode }) {
  return (
    <span className="rounded-md bg-raised px-1.5 py-px text-[10px] text-muted">{children}</span>
  )
}

/** Pill switch between a few options. */
export function Segmented<T extends string>({
  options,
  value,
  onChange
}: {
  options: { id: T; label: string }[]
  value: T
  onChange: (v: T) => void
}) {
  return (
    <div className="flex rounded-lg bg-raised p-0.5 text-[10px]">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => onChange(o.id)}
          className={
            'rounded-md px-2 py-0.5 transition-colors ' +
            (value === o.id ? 'bg-strong font-semibold text-bg' : 'text-muted hover:text-strong')
          }
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Card({
  title,
  right,
  children
}: {
  title: string
  right?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="mb-3 rounded-xl border border-border bg-raised/30 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-[10px] font-semibold uppercase tracking-wider text-muted">{title}</h3>
        {right}
      </div>
      {children}
    </section>
  )
}

/** One headline figure: small label above a large value, optional line below. */
export function Kpi({
  label,
  value,
  sub,
  color
}: {
  label: string
  value: string
  sub?: string
  color?: string
}) {
  return (
    <div className="min-w-0 rounded-xl border border-border bg-raised/30 px-2.5 py-2">
      <div className="truncate text-[10px] uppercase tracking-wider text-muted">{label}</div>
      <div
        className="truncate text-[15px] font-semibold tabular-nums"
        style={{ color: color ?? TEXT }}
      >
        {value}
      </div>
      {sub !== undefined && <div className="truncate text-[10px] text-muted">{sub}</div>}
    </div>
  )
}

export function Kv({ k, v, color }: { k: string; v: ReactNode; color?: string }) {
  return (
    <div className="flex justify-between gap-3 border-b border-line2 py-1 text-[11px] last:border-b-0">
      <span className="shrink-0 text-muted">{k}</span>
      <span className="truncate text-end tabular-nums" style={{ color: color ?? TEXT }}>
        {v}
      </span>
    </div>
  )
}

export function StatTable({
  rows,
  all,
  long,
  short
}: {
  rows: RowDef[]
  all: Side
  long: Side
  short: Side
}) {
  const cell = (r: RowDef, s: Side, dim?: boolean) => {
    const v = r.get(s)
    const color =
      r.signed && Number.isFinite(v) && v !== 0 ? (v > 0 ? GREEN : RED) : dim ? MUTED : TEXT
    return (
      <span className="text-end tabular-nums" style={{ color }}>
        {v === Infinity ? '∞' : Number.isFinite(v) ? r.fmt(v) : '—'}
      </span>
    )
  }
  return (
    <div className="text-[11px]">
      <div className="grid grid-cols-[1.6fr_1fr_1fr_1fr] gap-x-2 border-b border-border pb-1 text-[10px] uppercase text-muted">
        <span />
        <span className="text-end">All</span>
        <span className="text-end">Long</span>
        <span className="text-end">Short</span>
      </div>
      {rows.map((r) => (
        <div
          key={r.label}
          className="grid grid-cols-[1.6fr_1fr_1fr_1fr] gap-x-2 border-b border-line2 py-1 last:border-b-0"
        >
          <span className="text-muted">{r.label}</span>
          {cell(r, all)}
          {r.allOnly ? <span /> : cell(r, long, true)}
          {r.allOnly ? <span /> : cell(r, short, true)}
        </div>
      ))}
    </div>
  )
}
