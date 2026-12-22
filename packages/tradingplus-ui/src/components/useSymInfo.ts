import { useEffect, useRef, useState } from 'react'
import { market } from '@tradingplus/data-adapters'
import type { Remote } from '../bars/barRepo'
import { intervalLabel } from '../bars/intervals'
import { tabShown } from '../data'

interface SymInfo {
  // the symbol this describes: the previous one stays until the new info arrives
  symbol: string
  label?: string
  kind?: string
  source?: string
  open: boolean | null
}

// Legend metadata (instrument class, market open/closed, source + bar step) from the active provider.
// Refreshes on each wall-clock minute change, so Open/Closed flips on time.
export function useSymInfo(
  symbolName: string,
  streamKey: string | null | undefined,
  remoteRef: { current: Remote | null }
) {
  const [symInfo, setSymInfo] = useState<SymInfo | null>(null)
  const symOpenRef = useRef<boolean | null>(null)
  symOpenRef.current = symInfo?.symbol === symbolName ? symInfo.open : null
  useEffect(() => {
    const rem = remoteRef.current
    if (!rem) {
      setSymInfo(null)
      return
    }
    let dead = false
    const source = (market.providerName(rem.id) ?? '').split(' ')[0] + ' ' + intervalLabel(rem.step)
    const run = async () => {
      try {
        const i = await market.info(rem.id)
        if (!dead) {
          setSymInfo({
            symbol: rem.id,
            label: i?.label,
            kind: i?.type,
            source,
            open: i?.open ?? null
          })
        }
      } catch {
        if (!dead) setSymInfo({ symbol: rem.id, source, open: null })
      }
    }
    void run()
    let id = 0
    const tick = () => {
      if (tabShown()) void run()
      id = window.setTimeout(tick, 60000 - (Date.now() % 60000) + 300)
    }
    id = window.setTimeout(tick, 60000 - (Date.now() % 60000) + 300)
    return () => {
      dead = true
      window.clearTimeout(id)
    }
  }, [symbolName, streamKey])
  return { symInfo, symOpenRef }
}
