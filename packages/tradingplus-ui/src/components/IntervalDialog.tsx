import { useEffect, useState } from 'react'
import { INTERVAL_LIST } from '../bars/intervals'

const UNIT: Record<string, number> = { m: 60, h: 3600, d: 86400, w: 604800 }

/** '5' = 5 minutes, '4h', 'd', '1w'; only intervals of INTERVAL_LIST resolve. */
function parseInterval(text: string) {
  const m = /^\s*(\d+)?\s*([mhdw])?\s*$/i.exec(text)
  if (!m || (!m[1] && !m[2])) return null
  const sec = (m[1] ? Number(m[1]) : 1) * UNIT[(m[2] ?? 'm').toLowerCase()]
  return INTERVAL_LIST.find((i) => i.sec === sec) ?? null
}

/** Type-to-change interval: opens when a digit is typed on the chart, Enter applies, Esc closes. */
export function IntervalDialog({
  seed,
  onApply,
  onClose
}: {
  seed: string
  current?: number
  onApply: (sec: number) => void
  onClose: () => void
}) {
  const [text, setText] = useState(seed)
  const hit = parseInterval(text)
  const bad = text.trim() !== '' && !hit

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-[var(--z-modal)] flex items-center justify-center op-scrim max-md:items-end"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Change interval"
        className="w-72 rounded-2xl border border-border bg-bg px-6 py-7 text-center op-shadow-panel max-md:w-full max-md:max-w-full max-md:rounded-b-none max-md:rounded-t-2xl max-md:border-b-0 max-md:px-3 max-md:pt-3 max-md:pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
      >
        <h2 className="mb-5 text-lg font-bold text-strong">Change interval</h2>
        <input
          autoFocus
          aria-label="Interval"
          spellCheck={false}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onFocus={(e) => e.currentTarget.setSelectionRange(text.length, text.length)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && hit) {
              e.preventDefault()
              onApply(hit.sec)
              onClose()
            }
          }}
          className={
            'h-12 w-full rounded-lg border-2 bg-transparent text-center text-lg text-strong outline-none ' +
            (bad ? 'border-down' : 'border-accent')
          }
        />
        <p className={'mt-2 h-4 text-xs ' + (bad ? 'text-down' : 'text-muted')}>
          {hit ? hit.name : bad ? 'Not available' : ''}
        </p>
      </div>
    </div>
  )
}
