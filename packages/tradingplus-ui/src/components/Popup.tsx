import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import { createPortal } from 'react-dom'
import { placePopup, triggerAxis } from './placePopup'
import { Icon } from './Icon'

// THE shared popup-list look (drawing tools, intervals, indicators, scripts, history, templates).
// Surface = --color-bg with a --color-border outline like every other panel; rows are inset rounded pills
// (panel p-1 + rounded-md rows); hover = --color-border (same as the rest of the app), active = accent tint.
export const MENU_PANEL =
  'menu-pop overflow-auto rounded-lg border border-border bg-bg p-1 op-shadow-pop'
const MENU_HEADER =
  'flex items-center justify-between border-b border-line px-3 py-2 text-xs font-semibold text-strong'
const MENU_SECTION = 'px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-muted'
const MENU_SECTION_BTN =
  'flex w-full cursor-pointer items-center justify-between rounded-md ' +
  MENU_SECTION +
  ' hover:text-fg'
const MENU_DIVIDER = 'my-1 border-t border-border'
const MENU_ROW =
  'flex w-full cursor-pointer items-center gap-2 rounded-md px-3 py-1.5 text-start text-xs outline-none transition-colors focus-visible:bg-border'
const MENU_ROW_IDLE = 'text-fg hover:bg-border'
const MENU_ROW_ACTIVE = 'bg-accent/20 font-medium text-strong'
const MENU_HINT = 'ms-auto shrink-0 text-[10px] text-muted'
const MENU_EMPTY = 'px-3 py-3 text-xs text-muted'
const menuRow = (active: boolean) => MENU_ROW + ' ' + (active ? MENU_ROW_ACTIVE : MENU_ROW_IDLE)

interface PopupProps {
  onClose: () => void
  // position and size classes (start-0 top-full mt-1 w-52 ...); the look comes from MENU_PANEL
  className?: string
  role?: string
  // when set, the panel is portaled to body and fixed under (or above) this element, so it is never clipped by a scrolling parent
  anchorRef?: RefObject<HTMLElement | null>
  // with anchorRef: 'v' = trigger sits in a vertical bar (opens to its right, starting at its top), 'h' = horizontal bar (opens below it); default = auto from the trigger's shape
  axis?: 'h' | 'v'
  // legacy, ignored: the panel is measured, not estimated
  width?: number
  children: ReactNode
}

/**
 * THE shared popup list. Render it only while open, inside the relative wrapper that holds the trigger.
 * Closes on Esc and on any pointer press outside the panel and its wrapper (so the trigger can still toggle).
 */
export function Popup({ onClose, className = '', role, children, anchorRef, axis }: PopupProps) {
  const ref = useRef<HTMLDivElement>(null)
  const markerRef = useRef<HTMLSpanElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number; cap?: number } | null>(null)
  // the element the panel hangs from: the given anchor, else the wrapper that holds the trigger
  const anchorEl = () => (anchorRef ? anchorRef.current : markerRef.current?.parentElement) ?? null
  // measured placement (see placePopup): below the trigger, else above it, else centred in the window
  const runs = useRef(0)
  const place = () => {
    const el = ref.current
    const a = anchorEl()
    if (!el || !a) return
    // a size that flips with the position would re-place forever: stop after a few placements in one frame
    if (runs.current++ > 4) return
    requestAnimationFrame(() => {
      runs.current = 0
    })
    const w = el.offsetWidth
    const h = el.offsetHeight
    // orientation comes from the bar the trigger sits in (its parent's width and height) unless the caller sets axis
    const p = placePopup(a.getBoundingClientRect(), w, h, 4, axis ?? triggerAxis(a))
    const cap = h >= window.innerHeight - 16 ? window.innerHeight - 16 : undefined
    setPos((v) =>
      v && v.left === p.x && v.top === p.y && v.cap === cap ? v : { left: p.x, top: p.y, cap }
    )
  }
  useLayoutEffect(place)
  useEffect(() => {
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [])
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const el = ref.current
      if (!el || !(e.target instanceof Node)) return
      if (el.contains(e.target) || anchorEl()?.contains(e.target)) return
      closeRef.current()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      closeRef.current()
    }
    document.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [])
  // always portaled to body and fixed, so no scrolling parent or modal can clip it; the caller's position classes
  // (start-0 top-full mt-1 ...) are overridden by the measured placement, the size classes still apply
  return (
    <>
      {!anchorRef && <span ref={markerRef} hidden />}
      {createPortal(
        <div
          ref={ref}
          data-dd=""
          role={role}
          style={{
            left: pos?.left ?? 0,
            top: pos?.top ?? 0,
            right: 'auto',
            bottom: 'auto',
            margin: 0,
            zIndex: 'var(--z-popup)',
            visibility: pos ? undefined : 'hidden',
            maxHeight: pos?.cap ?? (anchorRef ? '60vh' : undefined)
          }}
          className={
            'fixed ' + MENU_PANEL + ' ' + className + (anchorRef ? '' : ' max-md:max-h-[70dvh]')
          }
        >
          {children}
        </div>,
        document.body
      )}
    </>
  )
}

export function PopupItem({
  active = false,
  onClick,
  className = '',
  title,
  icon,
  hint,
  action,
  draggable,
  onDragStart,
  onDragOver,
  onDrop,
  children
}: {
  active?: boolean
  onClick: () => void
  className?: string
  title?: string
  // leading icon slot and right-aligned note slot
  icon?: ReactNode
  hint?: ReactNode
  // trailing action (star, trash...) pinned to the row end; shown by the caller's own classes (e.g. group-hover:visible)
  action?: ReactNode
  draggable?: boolean
  onDragStart?: (e: React.DragEvent) => void
  onDragOver?: (e: React.DragEvent) => void
  onDrop?: (e: React.DragEvent) => void
  children: ReactNode
}) {
  const btn = (
    <button
      type="button"
      title={title}
      onClick={onClick}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      className={
        menuRow(active) +
        // the action lies over the row, not inside it: keep the row lit while the pointer is on the action
        (action ? ' pe-8 ' + (active ? '' : 'group-hover:bg-border ') : ' ') +
        className
      }
    >
      {icon && <span className="flex shrink-0 items-center text-fg2">{icon}</span>}
      {children}
      {hint && <span className={MENU_HINT}>{hint}</span>}
    </button>
  )
  if (!action) return btn
  return (
    <div className="group relative">
      {btn}
      <span className="absolute end-2 top-1/2 flex -translate-y-1/2 items-center">{action}</span>
    </div>
  )
}

export function PopupHeader({ children }: { children: ReactNode }) {
  return <div className={MENU_HEADER}>{children}</div>
}

/** Section label. With onToggle it becomes a collapsible group header (chevron flips when collapsed). */
export function PopupSection({
  onToggle,
  collapsed = false,
  children
}: {
  onToggle?: () => void
  collapsed?: boolean
  children: ReactNode
}) {
  if (!onToggle) return <div className={MENU_SECTION}>{children}</div>
  return (
    <button type="button" onClick={onToggle} className={MENU_SECTION_BTN}>
      {children}
      <Icon
        name="chevron-up"
        size={12}
        style={{ transform: collapsed ? 'rotate(180deg)' : undefined }}
      />
    </button>
  )
}

export function PopupDivider() {
  return <div className={MENU_DIVIDER} />
}

export function PopupEmpty({ children }: { children: ReactNode }) {
  return <p className={MENU_EMPTY}>{children}</p>
}
