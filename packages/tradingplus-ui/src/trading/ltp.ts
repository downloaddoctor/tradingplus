import { useEffect, useState } from 'react'
import { visibleInterval } from '../data'
import { market } from '@tradingplus/data-adapters'
import { yahooId } from './positions'

/** Latest price per symbol (Yahoo quotes, refreshed every 30 s). */
export function useLtp(syms: string[]): Record<string, number> {
  const [ltp, setLtp] = useState<Record<string, number>>({})
  const key = syms.join(',')
  useEffect(() => {
    if (!key) return
    const list = key.split(',')
    let dead = false
    const ctl = new AbortController()
    const load = async () => {
      try {
        const q = await market.quotes(list.map(yahooId), ctl.signal)
        if (dead) return
        const out: Record<string, number> = {}
        list.forEach((s) => {
          const x = q[yahooId(s)]
          if (x) out[s] = x.price
        })
        setLtp((p) => ({ ...p, ...out }))
      } catch {
        /* proxy down: keep the last prices */
      }
    }
    void load()
    const stop = visibleInterval(() => void load(), 30000)
    return () => {
      dead = true
      ctl.abort()
      stop()
    }
  }, [key])
  return ltp
}
