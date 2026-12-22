import type { ReactNode } from 'react'
import { Icon } from './Icon'

import { count, plain as fmt } from '../trading/format'

export interface RowStatus {
  text: string
  color: string
}

const fmtMs = (ms: number): string => {
  const r = Math.round(ms)
  if (r < 1000) return r + 'ms'
  const s = ms / 1000
  return (s >= 100 ? String(Math.round(s)) : String(Number(s.toPrecision(3)))) + 's'
}

export const statusOf = (s?: { state: string; ms?: number }): RowStatus | undefined => {
  if (!s) return undefined
  if (s.state === 'loading') return { text: 'loading…', color: 'var(--color-orange)' }
  if (s.state === 'running') return { text: 'running…', color: 'var(--color-orange)' }
  if (s.state === 'error') return { text: 'failed', color: 'var(--color-down)' }
  return { text: '✓ ' + fmtMs(s.ms ?? 0), color: 'var(--color-muted)' }
}

export const paramsOf = (
  inputs: Record<string, number | string>,
  defs?: Array<{ name: string; kind: string; def: number | string }>
): string =>
  (defs ?? [])
    .filter((d) => d.kind === 'int' || d.kind === 'float')
    .map((d) => String(inputs[d.name] ?? d.def))
    .join(' ')

export const btn = 'icon-btn h-5 w-5 text-fg2 hover:text-strong'

export interface RowProps {
  title: string
  hidden: boolean
  values: Array<{ v: number; c: string }>
  onToggle: () => void
  onSettings: () => void
  onRemove: () => void
  extra?: ReactNode
  status?: RowStatus
  // bars processed by the script in its last run
  bars?: number
  params?: string
  // version tag of an older script version running on the chart, e.g. 'v2 (old)'
  badge?: string
  badgeTitle?: string
  onSource?: () => void
  // alert bell: shown only for rows that can mute alerts
  alertsOff?: boolean
  onAlerts?: () => void
}

/** One indicator row: title, inputs, status, values at the crosshair, hover buttons. */
export function LegendRow({
  title,
  hidden,
  values,
  onToggle,
  onSettings,
  onRemove,
  status,
  bars,
  params,
  badge,
  badgeTitle,
  onSource,
  alertsOff,
  onAlerts
}: RowProps) {
  // Title, inputs and status: shown in the row and repeated inside the hover box.
  const head = (
    <>
      <span className={'whitespace-nowrap ' + (hidden ? 'text-muted' : 'text-fg')}>{title}</span>
      {badge && (
        <span
          title={badgeTitle}
          className="whitespace-nowrap rounded-md border border-border2 px-1 font-mono text-[10px] text-muted"
        >
          {badge}
        </span>
      )}
      {params && (
        <span className="whitespace-nowrap font-mono text-[11px] text-muted">{params}</span>
      )}
      {status && (
        <span className="whitespace-nowrap font-mono text-[10px]" style={{ color: status.color }}>
          {status.text}
        </span>
      )}
      {bars !== undefined && bars > 0 && (
        <span
          className="whitespace-nowrap font-mono text-[10px] text-muted max-md:hidden"
          title="Bars processed by this indicator"
        >
          {count(bars)} bars
        </span>
      )}
    </>
  )
  return (
    <div
      tabIndex={-1}
      className="group pointer-events-auto relative flex w-fit max-w-[70vw] items-center gap-2 px-1 py-0 text-[11px] leading-5"
    >
      {head}
      <span className="flex items-center">
        {!hidden && (
          <span className="flex gap-1.5 font-mono text-[11px]">
            {values.map((x, i) => (
              <span key={i} style={{ color: x.c.slice(0, 7) }}>
                {fmt(x.v)}
              </span>
            ))}
          </span>
        )}
        {hidden && (
          <span className="flex h-5 w-5 items-center justify-center text-fg2">
            <Icon name="eye-off" size={14} />
          </span>
        )}
        <span className="absolute left-0 top-0 z-[var(--z-chart-base)] hidden h-full items-center gap-2 rounded-md bg-bg px-1 ring-1 ring-border group-hover:flex max-md:group-focus-within:flex">
          {head}
          <span className="flex items-center gap-0.5">
            <button
              type="button"
              className={btn}
              title={hidden ? 'Show' : 'Hide'}
              aria-label={hidden ? 'Show' : 'Hide'}
              onClick={onToggle}
            >
              {hidden ? <Icon name="eye-off" size={14} /> : <Icon name="eye" size={14} />}
            </button>
            <button
              type="button"
              className={btn}
              title="Settings"
              aria-label="Settings"
              onClick={onSettings}
            >
              <Icon name="settings" size={14} />
            </button>
            {onAlerts && (
              <button
                type="button"
                className={btn}
                title={
                  alertsOff
                    ? 'Alerts show on this chart only. Click to also alert while this symbol is not open'
                    : 'Alerts show on this chart and also while this symbol is not open (click to stop the background alerts)'
                }
                aria-label="Toggle alerts"
                onClick={onAlerts}
              >
                <Icon name="bell" size={14} className={alertsOff ? 'opacity-40' : ''} />
              </button>
            )}
            {onSource && (
              <button
                type="button"
                className={btn}
                title="Source code"
                aria-label="Source code"
                onClick={onSource}
              >
                <Icon name="braces" size={14} />
              </button>
            )}
            <button
              type="button"
              className={btn}
              title="Remove"
              aria-label="Remove"
              onClick={onRemove}
            >
              <Icon name="trash-2" size={14} />
            </button>
          </span>
        </span>
      </span>
    </div>
  )
}
