import { useMemo, useRef } from 'react'
import { aggregateBars, aggregateTail, setTimeShiftsFromBars } from '@tradingplus/chart-engine'
import type { Bar } from '@tradingplus/chart-engine'
import { replayCount, replayCut } from './replayFeed'

// The bars on screen: the whole data aggregated to the interval (tail-only re-aggregation on a tick), or the
// replay prefix while a replay runs.
export function useChartBars(
  baseBars: Bar[],
  timeframe: number,
  replay: { active: boolean; time: number }
): { fullBars: Bar[]; bars: Bar[] } {
  // Full series of the whole data at the current timeframe. Replay steps slice this prefix
  // (replayFeed.ts) instead of re-aggregating the history up to the cursor.
  const aggCacheRef = useRef<{ base: Bar[]; tf: number; series: Bar[] } | null>(null)
  const fullBars = useMemo(() => {
    let series: Bar[]
    if (timeframe === 60) {
      series = baseBars
      aggCacheRef.current = null
    } else {
      const c = aggCacheRef.current
      const n = c ? c.base.length : 0
      // Same history, only the forming bar changed and/or bars were appended: re-aggregate the tail only.
      series =
        c &&
        c.tf === timeframe &&
        n >= 2 &&
        baseBars.length >= n &&
        baseBars[0] === c.base[0] &&
        baseBars[n - 2] === c.base[n - 2]
          ? aggregateTail(c.series, baseBars, n - 1, timeframe)
          : aggregateBars(baseBars, timeframe)
      aggCacheRef.current = { base: baseBars, tf: timeframe, series }
    }
    const out = series.length > 0 ? series : baseBars
    setTimeShiftsFromBars(out)
    return out
  }, [baseBars, timeframe])
  const replayCutRes = useMemo(
    () =>
      replay.active
        ? replayCut(baseBars, fullBars, timeframe, replayCount(baseBars, replay.time))
        : null,
    [baseBars, fullBars, timeframe, replay.active, replay.time]
  )

  const bars: Bar[] = replayCutRes ? replayCutRes.bars : fullBars

  return { fullBars, bars }
}
