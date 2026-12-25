import { useMemo, useRef } from 'react'
import type { Bar } from '@tradingplus/chart-engine'
import { symKey } from '../trading/tradingApi'
import { useChartSplits } from '../trading/tradingApi'

const wall = (b: Bar) => b.rt ?? b.time

/** Candles on the same split-adjusted scale as the imported orders: bars before an ex-date are divided by the ratio, volume multiplied. */
export function useSplitBars(bars: Bar[], symbol: string): Bar[] {
  const key = symKey(symbol.slice(symbol.indexOf(':') + 1))
  const list = useChartSplits(symbol, key)
  const cache = useRef<{ sig: string; seen: WeakMap<Bar, Bar> }>({ sig: '', seen: new WeakMap() })
  return useMemo(() => {
    if (!list || list.length === 0 || bars.length < 2) return bars
    // the jump may sit away from the ex-date (stored raw history joined to freshly fetched adjusted bars): look for it anywhere
    const act: { at: number; ratio: number }[] = []
    for (const s of list) {
      const want = Math.log(s.ratio)
      let best = -1
      let err = 0.05
      for (let i = 1; i < bars.length; i++) {
        const jump = Math.log(bars[i - 1].close / bars[i].open)
        const e = Math.abs(jump - want)
        if (Number.isFinite(jump) && e < err) {
          err = e
          best = i
        }
      }
      if (best > 0) act.push({ at: wall(bars[best]), ratio: s.ratio })
    }
    if (act.length === 0) return bars
    const sig = key + '|' + act.map((a) => a.at + ':' + a.ratio).join(',')
    if (cache.current.sig !== sig) cache.current = { sig, seen: new WeakMap() }
    const seen = cache.current.seen
    const last = Math.max(...act.map((a) => a.at))
    const out = bars.slice()
    for (let i = 0; i < out.length; i++) {
      const b = out[i]
      if (wall(b) >= last) break
      let f = 1
      for (const a of act) if (wall(b) < a.at) f *= a.ratio
      if (f === 1) continue
      let adj = seen.get(b)
      if (!adj) {
        adj = {
          ...b,
          open: b.open / f,
          high: b.high / f,
          low: b.low / f,
          close: b.close / f,
          volume: b.volume === undefined ? undefined : b.volume * f
        }
        seen.set(b, adj)
      }
      out[i] = adj
    }
    return out
  }, [bars, list, key])
}
