// Timers only matter while the tab is shown: a hidden tab skips the tick and resumes by itself when shown again.

/** True while the tab is not hidden. */
export const tabShown = (): boolean => document.visibilityState !== 'hidden'

/** setInterval that skips its ticks while the tab is hidden; returns the stop function. */
export function visibleInterval(fn: () => void, ms: number): () => void {
  const id = window.setInterval(() => {
    if (tabShown()) fn()
  }, ms)
  return () => window.clearInterval(id)
}
