import type { ReactNode } from 'react'
import { ColorPopover } from './ColorPopover'

// Row building blocks shared by the settings dialog pages.
export const label = 'text-sm text-fg'
export const section =
  'mb-2 mt-5 border-b border-line pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted'
export function Color({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <ColorPopover color={value} onColor={onChange} />
}

export function Row({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="flex min-h-11 items-center gap-3">
      <span className={label + ' w-44 shrink-0 max-md:w-auto max-md:min-w-0 max-md:shrink'}>
        {name}
      </span>
      <div className="flex items-center gap-3 max-md:ms-auto">{children}</div>
    </div>
  )
}

// Alerts page row: checkbox + label on the left, extras after it.
export function CheckRow({
  name,
  checked,
  onChange,
  children
}: {
  name: string
  checked: boolean
  onChange: (v: boolean) => void
  children?: ReactNode
}) {
  return (
    <div className="flex min-h-11 items-center gap-3">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="op-check"
        aria-label={name}
      />
      <span className={label}>{name}</span>
      {children}
    </div>
  )
}
