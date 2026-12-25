import { useState } from 'react'
import type { ReactNode } from 'react'
import { Icon } from './Icon'

const strong = 'text-strong'

import { amount } from '../format/format'
import { ccyOf } from '../trading/format'

// defined in format/format.ts and trading/format.ts; re-exported for the panels that already import them from here
export { amount, ccyOf }

function Coin({ name }: { name: string }) {
  return (
    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-border text-[11px] font-bold text-strong">
      {name.toUpperCase().charAt(0)}
    </span>
  )
}

/** Activity history of an order as a vertical timeline, newest first. */
export function Timeline({
  events
}: {
  events: { time: string; title: string; detail: string }[]
}) {
  return (
    <ol className="border-t border-border px-3 py-2 font-mono text-[11px]">
      {[...events].reverse().map((e, i) => (
        <li key={i} className="relative pb-2 ps-4 last:pb-0">
          <span className="absolute start-0 top-1 h-2 w-2 rounded-full bg-accent" />
          {i < events.length - 1 && (
            <span className="absolute bottom-0 start-[3.5px] top-3 w-px bg-border" />
          )}
          <span className="flex justify-between gap-2">
            <span className={'min-w-0 break-words ' + strong}>{e.title}</span>
            <span className={'shrink-0 text-muted'}>{e.time}</span>
          </span>
          <span className={'block break-words text-muted'}>{e.detail}</span>
        </li>
      ))}
    </ol>
  )
}

/** The one card of every account: open position, pending order or closed trade. Tapping it shows the children. */
export function Card(p: {
  name: string
  action: ReactNode
  right: string
  rightColor?: string
  subRight: string
  subColor?: string
  // small label / value cells under the header
  stats?: [string, string][]
  footLeft?: string
  footRight?: string
  highlight?: boolean
  title?: string
  onOpen?: () => void
  // always visible under the header
  pinned?: ReactNode
  children?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const foot = p.footLeft || p.footRight
  return (
    <div
      className={
        'shrink-0 overflow-hidden rounded-lg border bg-raised ' +
        (p.highlight ? 'border-accent' : 'border-transparent')
      }
    >
      <button
        type="button"
        title={p.title}
        aria-expanded={open}
        onClick={() => {
          setOpen((v) => !v)
          p.onOpen?.()
        }}
        className="flex w-full items-center gap-2.5 px-3 py-2.5 text-start hover:brightness-110"
      >
        <Coin name={p.name} />
        <span className="min-w-0 flex-1">
          <span className={'block truncate text-sm font-semibold ' + strong}>{p.name}</span>
          <span className={'mt-0.5 block truncate text-[12px] text-fg'}>{p.action}</span>
        </span>
        <span className="shrink-0 text-end">
          <span
            className="block font-mono text-sm font-semibold"
            style={{ color: p.rightColor ?? 'var(--color-muted)' }}
          >
            {p.right}
          </span>
          <span
            className={'mt-0.5 block font-mono text-[12px] text-muted'}
            style={p.subColor ? { color: p.subColor } : undefined}
          >
            {p.subRight}
          </span>
        </span>
        {p.children && (
          <Icon
            name="chevron-down"
            size={14}
            className={'shrink-0 transition-transform text-muted' + (open ? ' rotate-180' : '')}
          />
        )}
      </button>
      {p.stats && p.stats.length > 0 && (
        <div
          className="grid gap-x-2 border-t border-border px-3 py-2"
          style={{ gridTemplateColumns: 'repeat(' + p.stats.length + ', minmax(0, 1fr))' }}
        >
          {p.stats.map(([label, value]) => (
            <span key={label} className="min-w-0">
              <span className={'block text-[10px] uppercase tracking-wide text-muted'}>
                {label}
              </span>
              <span className={'block truncate font-mono text-[11px] text-fg'}>{value}</span>
            </span>
          ))}
        </div>
      )}
      {foot && (
        <div
          className={
            'flex items-baseline justify-between gap-2 border-t border-border px-3 py-1.5 text-[11px] ' +
            'text-muted'
          }
        >
          <span className="min-w-0 truncate font-mono">{p.footLeft}</span>
          <span className="shrink-0 font-mono">{p.footRight}</span>
        </div>
      )}
      {p.pinned}
      {open && p.children}
    </div>
  )
}
