import { useSync } from '../sync/sync'

/** Notification badge of the sync icon: link requests (red), else devices found (green once one is syncing). */
export function SyncBadge() {
  const hub = useSync((s) => s.hub)
  const pending = useSync((s) => s.pending.length)
  const found = useSync((s) => s.peers.length)
  const live = useSync((s) => s.sharing && s.peers.some((p) => p.sharing && s.links.includes(p.id)))
  const count = pending || found
  if (!hub || count === 0) return null
  const tone = pending ? 'var(--color-down)' : live ? 'var(--color-up)' : 'var(--color-muted)'
  return (
    <span
      aria-label={count + (pending ? ' connection requests' : ' devices found')}
      className="pointer-events-none absolute end-0 top-0 flex h-3.5 min-w-3.5 items-center justify-center rounded-full px-1 text-[9px] font-bold leading-none text-bg ring-2 ring-bg"
      style={{ background: tone }}
    >
      {count > 9 ? '9+' : count}
    </span>
  )
}
