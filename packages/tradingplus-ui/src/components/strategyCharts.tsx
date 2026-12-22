import { useId, useState } from 'react'
import type { Bucket } from '../script/strategyStats'
import { f2 } from '../trading/format'
import { GREEN, RED } from './strategyParts'

const CW = 400
const EQ_H = 150
const DD_H = 50

// [lowest, highest] over every series, always including 0
function extent(series: number[][]): [number, number] {
  let lo = 0
  let hi = 0
  for (const s of series) {
    for (const v of s) {
      if (v < lo) lo = v
      if (v > hi) hi = v
    }
  }
  return [lo, hi]
}

function path(vals: number[], lo: number, hi: number, h: number): string {
  const span = hi - lo || 1
  return vals
    .map((v, i) => {
      const x = vals.length > 1 ? (i / (vals.length - 1)) * CW : 0
      const y = h - ((v - lo) / span) * h
      return (i === 0 ? 'M' : 'L') + x.toFixed(1) + ',' + y.toFixed(1)
    })
    .join('')
}

function Dot({ color, dashed }: { color: string; dashed?: boolean }) {
  return (
    <span
      className="inline-block h-0 w-3 border-t-2 align-middle"
      style={{ borderColor: color, borderStyle: dashed ? 'dashed' : 'solid' }}
    />
  )
}

/** Equity curve over a drawdown strip on one shared time axis, with an optional buy and hold line and a hover read-out. */
export function EquityDrawdown({
  eq,
  hold,
  dd,
  pct
}: {
  eq: number[]
  hold: number[]
  dd: number[]
  pct: boolean
}) {
  const gid = useId()
  const [hover, setHover] = useState<number | null>(null)
  const [showHold, setShowHold] = useState(true)
  const hasHold = hold.length === eq.length
  const drawHold = hasHold && showHold
  const [lo, hi] = extent(drawHold ? [eq, hold] : [eq])
  const zeroY = EQ_H - ((0 - lo) / (hi - lo || 1)) * EQ_H
  const line = path(eq, lo, hi, EQ_H)
  const area = `${line}L${CW},${zeroY.toFixed(1)}L0,${zeroY.toFixed(1)}Z`
  const last = eq[eq.length - 1] ?? 0
  const color = last >= 0 ? GREEN : RED
  const ddLo = extent([dd])[0]
  const ddLine = path(dd, ddLo, 0, DD_H)
  const ddArea = `${ddLine}L${CW},0L0,0Z`
  const unit = pct ? '%' : ''
  const idx = hover ?? eq.length - 1
  const at = eq.length > 1 ? (idx / (eq.length - 1)) * 100 : 0
  return (
    <div>
      <div className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-muted">
        <span className="flex items-center gap-1">
          <Dot color={color} /> Strategy
        </span>
        {hasHold && (
          <button
            type="button"
            onClick={() => setShowHold((v) => !v)}
            title="Show or hide buy and hold"
            className={'flex items-center gap-1 ' + (showHold ? 'text-fg' : 'opacity-50')}
          >
            <Dot color="var(--color-muted)" dashed /> Buy &amp; hold
          </button>
        )}
        <span className="flex items-center gap-1">
          <span
            className="inline-block h-2 w-3 rounded-sm"
            style={{ background: RED, opacity: 0.35 }}
          />
          Drawdown
        </span>
      </div>
      <div
        className="relative cursor-crosshair"
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const b = e.currentTarget.getBoundingClientRect()
          if (eq.length < 2 || b.width <= 0) return
          const i = Math.round(((e.clientX - b.left) / b.width) * (eq.length - 1))
          setHover(Math.min(eq.length - 1, Math.max(0, i)))
        }}
      >
        <svg
          className="h-40 w-full rounded-lg bg-bg"
          viewBox={`0 0 ${CW} ${EQ_H}`}
          preserveAspectRatio="none"
          aria-label="Cumulative P&L"
        >
          <defs>
            <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" style={{ stopColor: color }} stopOpacity="0.35" />
              <stop offset="100%" style={{ stopColor: color }} stopOpacity="0" />
            </linearGradient>
          </defs>
          <line
            x1="0"
            x2={CW}
            y1={zeroY}
            y2={zeroY}
            stroke="var(--color-border2)"
            strokeDasharray="4 4"
            vectorEffect="non-scaling-stroke"
          />
          <path d={area} fill={`url(#${gid})`} />
          {drawHold && (
            <path
              d={path(hold, lo, hi, EQ_H)}
              fill="none"
              stroke="var(--color-muted)"
              strokeWidth="1.25"
              strokeDasharray="5 4"
              vectorEffect="non-scaling-stroke"
            />
          )}
          <path
            d={line}
            fill="none"
            stroke={color}
            strokeWidth="1.75"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <svg
          className="mt-1 h-12 w-full rounded-lg bg-bg"
          viewBox={`0 0 ${CW} ${DD_H}`}
          preserveAspectRatio="none"
          aria-label="Drawdown"
        >
          <path d={ddArea} fill={RED} fillOpacity="0.2" />
          <path
            d={ddLine}
            fill="none"
            stroke={RED}
            strokeWidth="1.25"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <div
          className="pointer-events-none absolute inset-y-0 w-px bg-border2"
          style={{ left: at + '%', opacity: hover === null ? 0 : 1 }}
        />
        <span className="pointer-events-none absolute left-1.5 top-1 text-[9px] text-muted">
          {f2(hi)}
          {unit}
        </span>
        <span
          className="pointer-events-none absolute end-1.5 top-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-bg"
          style={{ background: color }}
        >
          {hover === null ? 'Total' : hover === 0 ? 'Start' : 'Trade ' + hover} {f2(eq[idx] ?? 0)}
          {unit}
        </span>
        {hover !== null && (
          <span className="pointer-events-none absolute bottom-1 end-1.5 rounded-md bg-raised px-1.5 py-0.5 text-[10px] tabular-nums text-muted">
            DD {f2(dd[idx] ?? 0)}
            {unit}
          </span>
        )}
      </div>
    </div>
  )
}

/** Histogram of per-trade P&L: green bars right of zero, red bars left of it. */
export function PnlHistogram({ buckets }: { buckets: Bucket[] }) {
  if (buckets.length === 0) return null
  const max = Math.max(1, ...buckets.map((b) => b.n))
  return (
    <div>
      <div className="flex h-20 items-end gap-0.5">
        {buckets.map((b, i) => (
          <div
            key={i}
            title={`${f2(b.lo)} to ${f2(b.hi)}: ${b.n} trades`}
            className="flex-1 rounded-t-sm"
            style={{
              height: (b.n / max) * 100 + '%',
              minHeight: b.n ? 2 : 0,
              background: (b.lo + b.hi) / 2 >= 0 ? GREEN : RED,
              opacity: 0.85
            }}
          />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[10px] tabular-nums text-muted">
        <span>{f2(buckets[0].lo)}</span>
        <span>{f2(buckets[buckets.length - 1].hi)}</span>
      </div>
    </div>
  )
}
