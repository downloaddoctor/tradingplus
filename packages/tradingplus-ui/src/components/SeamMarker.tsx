// Roadblock at the seam where older saved candles meet the chart: the candles between them are missing, and the
// chart closes time gaps, so without it the break cannot be seen.
export function SeamMarker({ at, zero }: { at: number; zero: number }) {
  if (at < 0 || at > 1) return null
  // centred on the seam, at the history-end dino's height: on price 0, else on the bottom edge
  const floor = Math.max(zero, 0)
  const title = 'Missing candles: older saved data was added here'
  return (
    <div className="pointer-events-none absolute bottom-0 left-0 right-[var(--price-w)] top-0 z-[var(--z-hud)] overflow-hidden">
      <div
        className="absolute top-0 border-l border-dashed border-accent"
        // ends above the icon, so it never cuts through it
        style={{ left: at * 100 + '%', bottom: 'calc(' + floor * 100 + '% + 32px)' }}
      />
      <div
        role="img"
        aria-label={title}
        title={title}
        className="pointer-events-auto absolute -translate-x-1/2 text-accent"
        style={{ left: at * 100 + '%', bottom: 'calc(' + floor * 100 + '% + 2px)' }}
      >
        <svg
          width="40"
          height={(40 * 2) / 3}
          viewBox="-1.5 3 27 18"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.35"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="2" y="7" width="20" height="8" rx="1" />
          <path d="m5 15 6-8M12 15l6-8M6 15v5M18 15v5M6 4v3M18 4v3" />
        </svg>
      </div>
    </div>
  )
}
