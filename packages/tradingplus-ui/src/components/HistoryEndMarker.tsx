import { count } from '../trading/format'

const TEXT = {
  start: {
    title: 'This is the very beginning',
    message: 'You’ve made your way through all available data.',
    label: 'Loaded history',
    action: 'Got it'
  },
  limit: {
    title: 'Free data ends here',
    message: 'Through the free proxy, data is only available up to this point.',
    label: 'Free proxy',
    action: 'Got it'
  },
  cap: {
    title: 'History limit reached',
    message: 'The chart has loaded as many candles as it can hold.',
    label: 'Chart limit',
    action: 'Got it'
  }
}

function Dino({ size }: { size: number }) {
  return (
    <svg
      width={size}
      height={(size * 2) / 3}
      viewBox="0 0 48 32"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 21c0-2 2-3 4-3h3c3-7 8-10 14-10s11 4 14 10l8 4-9 1c-1 2-2 3-3 3v4h-4v-3H18v3h-4v-5c-2-1-3-2-4-3H6c-2 0-3 0-3-1z" />
      <path d="m15 11 1-6 5 3M23 8l4-6 3 7M33 12l6-3-1 8" />
      <path d="M7 20.5h.01" />
    </svg>
  )
}

/**
 * History-end notice for every reason ('start', 'limit', 'cap'). A dino stands on price 0 just before the first
 * candle; clicking it toggles a card pinned 45px left of the oldest candle, vertically centred, moving with pan/zoom and clipped by the plot edges, never clamped (icon, title, message,
 * a row with the loaded bar count, action button). The card opens by itself once per symbol and step.
 */
export function HistoryEndMarker({
  at,
  zero,
  reason,
  bars,
  open,
  onToggle,
  onShowSaved
}: {
  /** set when older saved candles exist beyond a gap */
  onShowSaved?: () => void
  /** position of the oldest candle as a fraction of the plot width */
  at: number
  /** position of price 0 as a fraction of the plot height, measured from the bottom */
  zero: number
  reason: keyof typeof TEXT
  /** number of candles loaded */
  bars?: number
  open: boolean
  onToggle: (open: boolean) => void
}) {
  const { title, message, label, action } = TEXT[reason]
  // price 0 is usually below the view: the dino then rests on the bottom edge of the plot
  const showDino = zero <= 1
  const floor = Math.max(zero, 0)
  return (
    <div className="pointer-events-none absolute bottom-0 left-0 right-[var(--price-w)] top-0 z-[var(--z-hud)] overflow-hidden">
      {showDino && (
        <button
          type="button"
          title={title}
          aria-label={title}
          onClick={() => onToggle(!open)}
          className="pointer-events-auto absolute text-accent"
          style={{
            right: 'calc(' + (1 - at) * 100 + '% + 8px)',
            bottom: 'calc(' + floor * 100 + '% + 2px)'
          }}
        >
          <Dino size={40} />
        </button>
      )}
      {open && (
        <div
          role="dialog"
          aria-label={title}
          className="pointer-events-auto absolute top-1/2 max-h-[calc(100%-1rem)] w-[340px] -translate-y-1/2 overflow-y-auto rounded-2xl bg-raised p-5 text-center max-md:w-[240px] max-md:!p-3"
          style={{ right: 'calc(' + (1 - at) * 100 + '% + 45px)' }}
        >
          <div className="flex flex-col items-center text-fg2">
            <Dino size={64} />
            <div className="mt-1 h-px w-16 bg-current" />
          </div>
          <h2 className="mt-4 text-xl font-semibold text-strong">{title}</h2>
          <p className="mx-auto mt-2 max-w-[260px] text-xs text-fg2">
            {message}
            {reason === 'start' ? ' Thanks for scrolling all the way here!' : ''}
          </p>
          {bars !== undefined && (
            <div className="mt-4 rounded-lg bg-bg px-3 py-2 text-left">
              <div className="text-[11px] text-fg2">Current</div>
              <div className="flex items-center justify-between text-sm font-semibold text-strong">
                <span>{label}</span>
                <span>{count(bars)} bars</span>
              </div>
            </div>
          )}
          {onShowSaved && (
            <>
              <p className="mt-3 text-xs text-fg2">
                Older saved candles exist. Some candles between them and this chart are missing.
              </p>
              <button
                type="button"
                onClick={onShowSaved}
                className="mr-2 mt-4 rounded-lg border border-current px-4 py-2 text-sm font-medium text-strong"
              >
                Show older saved data
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => onToggle(false)}
            className="mt-4 rounded-lg bg-strong px-4 py-2 text-sm font-medium text-bg"
          >
            {action}
          </button>
        </div>
      )}
    </div>
  )
}
