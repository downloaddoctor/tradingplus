import type { ReactNode } from 'react'

// THE guide bar shown on top of the chart while a tool waits for the user (drawing points,
// replay start): a step chip, one line of text, optional extra buttons and a cancel button.
// Same look on phone and desktop.
export function GuideBar({
  chip,
  text,
  onCancel,
  cancelLabel,
  children
}: {
  chip: string
  text: string
  onCancel: () => void
  cancelLabel: string
  children?: ReactNode
}) {
  return (
    <div
      data-replay-ui
      className="pointer-events-auto absolute left-2 right-2 top-2 z-[var(--z-guide)] mx-auto flex max-w-md items-center gap-2 rounded-xl bg-bg/95 p-2 text-sm text-fg shadow-lg ring-1 ring-border"
    >
      <span className="whitespace-nowrap rounded-lg bg-border px-2.5 py-1.5 font-semibold">
        {chip}
      </span>
      <span className="flex-1 text-center">{text}</span>
      {children}
      <button
        type="button"
        className="rounded-lg p-1.5 hover:bg-border"
        aria-label={cancelLabel}
        title={cancelLabel}
        onClick={onCancel}
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        >
          <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />
        </svg>
      </button>
    </div>
  )
}
