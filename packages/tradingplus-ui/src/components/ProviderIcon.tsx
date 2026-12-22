import { useState } from 'react'
import type { ReactNode } from 'react'
import { getBrokerModule } from '../trading/brokers/registry'

const txt = (t: string): ReactNode => (
  <text x="12" y="16.5" textAnchor="middle" fontSize="13" fontWeight="700" fill="currentColor">
    {t}
  </text>
)

// drawn marks per data source: the fallback when public/icons/providers/{id}.png fails to load
const MARKS: Record<string, { bg: string; fg: string; glyph: ReactNode }> = {
  binance: {
    bg: '#F0B90B',
    fg: '#1E2026',
    glyph: (
      <path
        fill="currentColor"
        d="M12 5l2.2 2.2L12 9.4 9.8 7.2zM6 10l2.2 2L6 14l-2.2-2zM18 10l2.2 2-2.2 2-2.2-2zM12 14.6l2.2 2.2L12 19l-2.2-2.2zM12 10.4l1.6 1.6-1.6 1.6-1.6-1.6z"
      />
    )
  },
  yahoo: { bg: '#6001D2', fg: '#FFFFFF', glyph: txt('Y!') }
}

export function ProviderIcon({ id, name, size = 28 }: { id: string; name: string; size?: number }) {
  const b = getBrokerModule(id)?.mark
  const m = b ? { bg: b.bg, fg: b.fg, glyph: txt(b.text) } : MARKS[id]
  const [failed, setFailed] = useState(false)
  if (m && !failed) {
    return (
      <img
        src={import.meta.env.BASE_URL + 'icons/providers/' + id + '.png'}
        alt={name}
        title={name}
        width={size}
        height={size}
        onError={() => setFailed(true)}
        className="shrink-0 rounded-full object-cover"
      />
    )
  }
  return (
    <span
      title={name}
      className="flex shrink-0 items-center justify-center rounded-full"
      style={{
        width: size,
        height: size,
        background: m?.bg ?? 'var(--color-border)',
        color: m?.fg ?? 'var(--color-fg)'
      }}
    >
      <svg width={size * 0.75} height={size * 0.75} viewBox="0 0 24 24" aria-hidden="true">
        {m?.glyph ?? txt(name.slice(0, 1).toUpperCase())}
      </svg>
    </span>
  )
}
