// Shared compact rail button: same colours and hover/active look as before, only smaller (h-9 w-9)
// so the left and right rails are equally narrow and tightly packed.
export function railBtn(on: boolean, side: 'start' | 'end'): string {
  const base = 'icon-btn h-9 w-9 transition-colors max-md:shrink-0 '
  if (side === 'start') return base + (on ? 'bg-raised text-strong' : 'text-fg')
  return base + (on ? 'bg-border text-fg' : 'text-muted hover:text-fg')
}
