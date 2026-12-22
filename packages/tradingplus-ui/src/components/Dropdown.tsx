import { fieldCls } from './Field'
import { placePopup, triggerAxis } from './placePopup'
import { MENU_PANEL } from './Popup'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

interface DropdownOption<T extends string | number> {
  value: T
  label: string
  desc?: ReactNode
  // right-aligned note on the same row (e.g. a date or an icon)
  hint?: ReactNode
}

interface DropdownProps<T extends string | number> {
  value: T
  options: DropdownOption<T>[]
  onChange: (value: T) => void
  className?: string
  menuWidth?: number
  ariaLabel?: string
  // also show the selected option's hint on the closed button
  showHint?: boolean
  // 'field' = same box as the dialog text inputs (fieldCls: rounded-md, --color-border border, text-xs)
  variant?: 'compact' | 'field' | 'bare'
}

/** Themed dropdown used instead of the native select: same look everywhere (selected row light, optional description line). */
export function Dropdown<T extends string | number>({
  value,
  options,
  onChange,
  className = '',
  menuWidth,
  ariaLabel,
  showHint,
  variant = 'compact'
}: DropdownProps<T>) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ left: number; top: number; width: number } | null>(null)
  const ref = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const cur = options.find((o) => o.value === value)
  // menuWidth is exact only for menus with descriptions (their text has to wrap); otherwise it is a minimum
  const fixedWidth = options.some((o) => o.desc) ? menuWidth : undefined

  const toggle = () => {
    setPos(null)
    setOpen((v) => !v)
  }

  // place the menu from its measured size, with the same rules as Popup
  useLayoutEffect(() => {
    const menu = menuRef.current
    const r = ref.current?.getBoundingClientRect()
    if (!open || !menu || !r) return
    const p = placePopup(r, menu.offsetWidth, menu.offsetHeight, 4, triggerAxis(ref.current))
    setPos((v) =>
      v && v.left === p.x && v.top === p.y && v.width === r.width
        ? v
        : { left: p.x, top: p.y, width: r.width }
    )
  })

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setOpen(false)
    }
    const close = () => setOpen(false)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('resize', close)
    }
  }, [open])

  return (
    <>
      <button
        ref={ref}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={toggle}
        className={
          (variant === 'field'
            ? 'flex min-w-0 cursor-pointer items-center justify-between gap-2 text-left ' +
              fieldCls() +
              ' '
            : variant === 'bare'
              ? 'flex min-w-0 cursor-pointer items-center justify-between gap-2 text-left '
              : 'flex min-w-0 cursor-pointer items-center justify-between gap-2 text-left ' +
                fieldCls(true) +
                ' ') + className
        }
      >
        <span className="truncate">{cur?.label ?? ''}</span>
        {showHint && cur?.hint && (
          <span className="ms-auto shrink-0 text-[11px] text-muted">{cur.hint}</span>
        )}
        <span className="shrink-0 text-muted">▾</span>
      </button>
      {open && (
        <div
          className="fixed inset-0 z-[var(--z-menu)]"
          onMouseDown={(e) => {
            e.stopPropagation()
            setOpen(false)
          }}
        >
          <div
            ref={menuRef}
            role="listbox"
            className={'absolute max-h-64 w-max max-w-[calc(100vw-16px)] ' + MENU_PANEL}
            style={{
              left: pos?.left ?? 0,
              top: pos?.top ?? 0,
              width: fixedWidth,
              minWidth: menuWidth ?? Math.max(pos?.width ?? 0, 120),
              visibility: pos ? undefined : 'hidden'
            }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {options.map((o) => (
              <button
                key={String(o.value)}
                type="button"
                role="option"
                aria-selected={o.value === value}
                className={
                  'block w-full cursor-pointer rounded-md px-3 py-1.5 text-left transition-colors ' +
                  (o.value === value ? 'bg-accent/20 text-fg' : 'text-fg hover:bg-border')
                }
                onClick={() => {
                  onChange(o.value)
                  setOpen(false)
                }}
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold">{o.label}</span>
                  {o.hint && (
                    <span
                      className={'text-[11px] ' + (o.value === value ? 'text-fg2' : 'text-muted')}
                    >
                      {o.hint}
                    </span>
                  )}
                </div>
                {o.desc && <div className={'text-[11px] ' + 'text-fg2'}>{o.desc}</div>}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  )
}
