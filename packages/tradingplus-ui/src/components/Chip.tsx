/** THE rounded tab chip of the phone sheets (accent tint when active). */
export function Chip({
  active,
  onClick,
  children
}: {
  active: boolean
  onClick: () => void
  children: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={
        'h-9 shrink-0 rounded-full border px-4 text-xs transition-colors ' +
        (active
          ? 'border-accent bg-accent/20 font-medium text-strong'
          : 'border-border text-fg hover:bg-border')
      }
    >
      {children}
    </button>
  )
}
