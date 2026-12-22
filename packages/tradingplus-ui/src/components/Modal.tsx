import { useEffect } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { GHOST_BTN } from './Field'
import { SHEET_BODY, SHEET_FOOTER, SHEET_GUTTER, SHEET_HEADER } from './sheetSpacing'
import { useGrowOnly } from './useGrowOnly'

export interface ModalProps {
  title: string
  onClose: () => void
  subtitle?: ReactNode
  children: ReactNode
  width?: string
  align?: 'top' | 'center'
  z?: string
  bodyClassName?: string
  footerLeft?: ReactNode
  onDefaults?: () => void
  defaultsLabel?: string
  onCancel?: () => void
  cancelLabel?: string
  onOk?: () => void
  okLabel?: string
  okDisabled?: boolean
  danger?: boolean
  enterOk?: boolean
  // height only grows while open (up to the max height), so switching to a shorter tab does not shrink it; set it on tabbed modals
  growOnly?: boolean
}

/** THE shared modal: header (title, close, optional sub header), scrolling body, optional footer (template slot, Defaults, Cancel, Ok). */
export function Modal({
  title,
  onClose,
  subtitle,
  children,
  width = 'w-[30rem]',
  align = 'top',
  // above the phone sheets (z 60), which a modal can be opened from
  z = 'z-[var(--z-modal)]',
  bodyClassName = 'px-6 py-4 ' + SHEET_BODY,
  footerLeft,
  onDefaults,
  defaultsLabel = 'Defaults',
  onCancel,
  cancelLabel = 'Cancel',
  onOk,
  okLabel = 'Ok',
  okDisabled,
  danger,
  enterOk,
  growOnly
}: ModalProps) {
  const dialogRef = useGrowOnly(growOnly, '85dvh')
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      else if (e.key === 'Enter' && enterOk && onOk && !okDisabled) onOk()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, onOk, enterOk, okDisabled])

  const hasFooter = !!(footerLeft || onDefaults || onCancel || onOk)
  // portaled to body: a modal opened from a panel that has its own stacking context (the phone sheet is fixed, z 45) would otherwise sit under the sheet title bar and nav
  return createPortal(
    <div
      className={
        'pointer-events-auto fixed inset-0 flex justify-center op-scrim ' +
        z +
        (align === 'center' ? ' items-center' : ' items-start pt-16') +
        ' max-md:items-end max-md:pt-0'
      }
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={
          'flex max-h-[85vh] max-w-[95vw] flex-col rounded-2xl border border-border bg-bg op-shadow-panel max-md:max-h-[85dvh] max-md:w-full max-md:max-w-full max-md:rounded-b-none max-md:rounded-t-2xl max-md:border-x-0 max-md:border-b-0 max-md:pb-[env(safe-area-inset-bottom)] ' +
          width
        }
      >
        <div
          className={'flex shrink-0 items-center justify-between px-6 pb-3 pt-5 ' + SHEET_HEADER}
        >
          <h2 className="text-xl font-bold text-strong max-md:text-base max-md:font-semibold">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="icon-btn h-8 w-8 text-fg2 hover:text-strong"
          >
            ✕
          </button>
        </div>
        {subtitle && (
          <div className={'shrink-0 border-b border-line px-6 ' + SHEET_GUTTER}>{subtitle}</div>
        )}
        {!subtitle && <div className="shrink-0 border-b border-line" />}
        <div className={'min-h-0 flex-1 overflow-auto scroll-area ' + bodyClassName}>
          {children}
        </div>
        {hasFooter && (
          <div
            className={
              'relative flex shrink-0 items-center justify-between gap-2 border-t border-line px-6 pb-4 pt-3 ' +
              SHEET_FOOTER
            }
          >
            <div className="flex items-center gap-2">
              {footerLeft}
              {onDefaults && (
                <button type="button" onClick={onDefaults} className={GHOST_BTN}>
                  {defaultsLabel}
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              {onCancel && (
                <button
                  type="button"
                  onClick={onCancel}
                  className="rounded-md border border-strong px-5 py-2 text-sm font-semibold text-strong hover:bg-border"
                >
                  {cancelLabel}
                </button>
              )}
              {onOk && (
                <button
                  type="button"
                  onClick={onOk}
                  disabled={okDisabled}
                  className={
                    'rounded-md px-6 py-2 text-sm font-semibold disabled:opacity-40 ' +
                    (danger
                      ? 'bg-down text-on-accent hover:opacity-90'
                      : 'bg-strong text-bg hover:bg-fg')
                  }
                >
                  {okLabel}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  )
}
