import { useEffect } from 'react'
import type { MutableRefObject } from 'react'
import { instrumentId } from '@tradingplus/data-adapters'
import { useStore } from '../state/store'
import { getWatchItems as loadWatchlistItems } from '../workspace/watchlistStore'
import type { Remote } from '../bars/remoteData'

interface Refs {
  remote: MutableRefObject<Remote | null>
  symbol: MutableRefObject<string>
  open: MutableRefObject<(id: string) => Promise<void>>
}

// Up/Down step the chart symbol through the stored watchlist (works with the panel closed). Yields to inputs, dialogs, open dropdowns and Replay.
export function useWatchlistKeys(refs: Refs): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.defaultPrevented) return
      const t = e.target as HTMLElement | null
      if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return
      if (
        document.querySelector(
          'div.fixed.inset-0.z-10,div.fixed.inset-0.z-20,div.fixed.inset-0.z-30'
        )
      )
        return
      if (useStore.getState().replay.active) return
      const items = loadWatchlistItems()
      if (items.length === 0) return
      const rem = refs.remote.current
      const cur = rem ? rem.id : refs.symbol.current
      const i = items.findIndex((it) => instrumentId(it.providerId, it.symbol) === cur)
      const down = e.key === 'ArrowDown'
      const next =
        i < 0 ? (down ? 0 : items.length - 1) : (i + (down ? 1 : -1) + items.length) % items.length
      e.preventDefault()
      void refs.open.current(instrumentId(items[next].providerId, items[next].symbol))
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
    // refs are stable ref objects
  }, [])
}
