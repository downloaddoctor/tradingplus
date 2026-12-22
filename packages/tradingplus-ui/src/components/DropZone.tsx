import type { ReactNode } from 'react'
import { Icon } from './Icon'

/** THE file drop target of the import dialogs: dashed card with upload icon, title, hint and a row of badges. */
export function DropZone({
  over,
  title,
  hint,
  badges
}: {
  over: boolean
  title: string
  hint: ReactNode
  badges: ReactNode
}) {
  return (
    <>
      <span
        className={
          'flex aspect-square h-11 min-h-11 w-11 min-w-11 shrink-0 items-center justify-center rounded-full border border-border bg-bg transition-transform group-hover:-translate-y-0.5 ' +
          (over ? 'scale-110 text-accent' : 'text-fg')
        }
      >
        <Icon name="upload" size={20} />
      </span>
      <span className="flex flex-col gap-0.5">
        <span className="text-sm font-semibold text-fg">{title}</span>
        <span className="text-xs text-muted">{hint}</span>
      </span>
      <span className="flex items-center gap-1.5">{badges}</span>
    </>
  )
}

export const DROP_LABEL =
  'group relative flex cursor-pointer flex-col items-center gap-3 rounded-lg border border-dashed px-4 py-6 text-center transition-colors focus-within:border-accent hover:border-accent hover:bg-hover2 '

export const dropTone = (over: boolean): string =>
  over ? 'border-accent bg-raised' : 'border-border bg-raised/40'

/** Small file-type badge shown under the drop title. */
export function TypeBadge({ children }: { children: string }) {
  return (
    <span className="rounded-sm border border-border px-1.5 py-0.5 font-mono text-[10px] text-muted">
      {children}
    </span>
  )
}
