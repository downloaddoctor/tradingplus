import { useEffect, useMemo, useRef, useState } from 'react'
import type { Dispatch, MutableRefObject, SetStateAction } from 'react'
import type { Bar, Viewport } from '@tradingplus/chart-engine'
import { archived, savedOlder, storedBefore } from '../bars/barRepo'
import type { Remote } from '../bars/barRepo'
import { LATEST_BARS, loadOlder, nativeStep } from '../bars/remoteData'
import { timeShiftDelta } from '../chart/viewportMath'
import { useViewportSelector } from '../chart/viewportStore'
import { HISTORY_CHUNK_MAX_BASE } from './useDatasets'
import { useHasStrategy } from './useStrategyScope'

export const HISTORY_MAX_BARS = 400000

type Ref<T> = MutableRefObject<T>

interface Deps {
  timeframe: number
  baseBars: Bar[]
  bars: Bar[]
  olderTick: number
  closeGaps: (bars: Bar[]) => Bar[]
  setBaseBars: (bars: Bar[]) => void
  setViewport: Dispatch<SetStateAction<Viewport | null>>
  setOlderTick: Dispatch<SetStateAction<number>>
  setEndOpenKey: (key: string) => void
  baseRef: Ref<Bar[]>
  barsRef: Ref<Bar[]>
  rawBarsRef: Ref<Bar[]>
  remoteRef: Ref<Remote | null>
  pendingRef: Ref<string | null>
  loadingOlderRef: Ref<boolean>
  initKeyRef: Ref<number | null>
  viewportRef: Ref<Viewport | null>
  pendingLastShiftRef: Ref<{ bars: Bar[]; d: number } | null>
  scrollShiftRef: Ref<number>
  endShownRef: Ref<string>
}

// History to the left of the chart: provider paging, saved candles offered at the end, the end-of-history notice.
export function useOlderHistory(d: Deps) {
  const { timeframe, baseBars, bars, olderTick, closeGaps, setBaseBars, setViewport } = d
  const { setOlderTick, setEndOpenKey, baseRef, barsRef, rawBarsRef, remoteRef, pendingRef } = d
  const { loadingOlderRef, initKeyRef, viewportRef, pendingLastShiftRef, scrollShiftRef } = d
  const { endShownRef } = d
  const strategyScope = useHasStrategy()
  // Booleans from the viewport store: the caller re-renders only when the view crosses the oldest candle, not per pan step.
  const nearStart = useViewportSelector(
    (vp) => !!vp && baseBars.length > 0 && vp.left < baseBars[0].time + (vp.right - vp.left)
  )
  const pastStart = useViewportSelector(
    (vp) => !!vp && baseBars.length > 0 && vp.left < baseBars[0].time
  )
  const prependOlder = (older: Bar[]) => {
    const all = older.concat(rawBarsRef.current)
    rawBarsRef.current = all
    const closed = closeGaps(all)
    // closeGaps shifts every bar by the gaps before it, so prepending older bars (with nights/weekends) moves all
    // existing bars in chart time. Shift the viewport by the same delta so the view stays on the same candles.
    // Anchor on the bar at the view's left edge (matched by wall-clock time), not on the first bar: a changed median
    // step can move gap boundaries inside the old data, so the first bar's shift is not the shift at the view.
    const oldBars = baseRef.current
    const vpNow = viewportRef.current
    const delta = vpNow ? timeShiftDelta(oldBars, closed, older.length, vpNow.left) : 0
    if (delta !== 0) {
      scrollShiftRef.current += delta
      const pend = pendingLastShiftRef.current
      pendingLastShiftRef.current = {
        bars: barsRef.current,
        d: (pend && pend.bars === barsRef.current ? pend.d : 0) + delta
      }
      // the store updates synchronously: a wheel/drag frame before the re-render must not write the old view back
      setViewport((vp) => (vp ? { ...vp, left: vp.left + delta, right: vp.right + delta } : vp))
      window.dispatchEvent(new CustomEvent('tradingplus:time-shift', { detail: delta }))
    }
    setBaseBars(closed)
  }

  // set-aside saved candles older than the chart, offered once the provider has no more
  const [hasSaved, setHasSaved] = useState(false)
  // where shown saved candles meet the chart: the wall-clock time of the first bar after the gap
  const [seams, setSeams] = useState<Array<{ key: string; time: number }>>([])
  // chart time of that bar (null while the saved candles are not on screen)
  const seamsAt = useMemo(() => {
    const out: Array<{ time: number; at: number }> = []
    for (const s of seams) {
      if (s.key !== remoteRef.current?.key) continue
      const i = rawBarsRef.current.findIndex((b) => b.time === s.time)
      const at = i > 0 ? baseBars[i]?.time : undefined
      if (at !== undefined) out.push({ time: s.time, at })
    }
    return out
  }, [seams, baseBars])
  useEffect(() => {
    const rem = remoteRef.current
    const first = rawBarsRef.current[0]?.time
    setHasSaved(false)
    if (!rem?.done || first === undefined) return
    let dead = false
    void archived(rem.key, first).then((block) => {
      if (!dead) setHasSaved(!!block)
    })
    return () => {
      dead = true
    }
  }, [baseBars, olderTick])
  const showSaved = async () => {
    const rem = remoteRef.current
    const first = rawBarsRef.current[0]?.time
    if (!rem || first === undefined) return
    const older = await savedOlder(rem.key, first)
    const room = HISTORY_MAX_BARS - rawBarsRef.current.length
    if (remoteRef.current !== rem || rawBarsRef.current[0]?.time !== first) return
    if (older.length === 0 || room <= 0) return
    prependOlder(older.slice(-room))
    // one per gap; the same seam shown again after a reload of the symbol is not listed twice
    setSeams((all) => [
      ...all.filter((s) => s.key !== rem.key || s.time !== first),
      { key: rem.key, time: first }
    ])
    setEndOpenKey('')
  }

  // the test lab's auto run shows the saved candles itself
  const showSavedRef = useRef(showSaved)
  showSavedRef.current = showSaved
  useEffect(() => {
    const onSaved = () => void showSavedRef.current()
    window.addEventListener('tradingplus:lab-saved', onSaved)
    return () => window.removeEventListener('tradingplus:lab-saved', onSaved)
  }, [])

  // Provider data: same rule as above (near the start, or fewer than LATEST_BARS candles), but the
  // older chunk of LATEST_BARS (1000) candles comes from the provider. Stops when the provider has no more.
  useEffect(() => {
    const rem = remoteRef.current
    if (!rem || rem.done || loadingOlderRef.current || baseBars.length === 0) return
    if (baseBars.length >= HISTORY_MAX_BARS) return
    if (rem.retryAt && Date.now() < rem.retryAt) return
    // during an interval switch the old remote is still on screen: paging it with the new timeframe's chunk size would
    // fetch the whole new range at the old interval (1m bars for a 1d view)
    if (pendingRef.current || rem.step !== nativeStep(rem.id, timeframe)) return
    // a freshly shown symbol still has the previous symbol's viewport (other provider = other time range), which would
    // read as 'near the start' and fetch an older chunk; wait until the init effect has fitted the new view
    if (initKeyRef.current === null) return
    const chunk = Math.min(
      HISTORY_CHUNK_MAX_BASE,
      LATEST_BARS * Math.max(1, Math.round((timeframe || 60) / rem.step))
    )
    if (!(bars.length < LATEST_BARS || nearStart)) return
    const first = rawBarsRef.current[0]?.time
    if (first === undefined) return
    loadingOlderRef.current = true
    let grew = false
    void loadOlder(rem, first, chunk)
      .then((got) => {
        // never prepend a bar at or after the first stored one (a provider overshoot would duplicate timestamps)
        const older = got.bars.filter((b) => b.time < first)
        if (remoteRef.current !== rem) return
        rem.misses = older.length === 0 ? (rem.misses ?? 0) + 1 : 0
        if (got.end || rem.misses >= 3) {
          rem.done = true
          rem.end = got.end ?? 'start'
        }
        if (older.length === 0) {
          // a temporary provider gap also answers empty: ask again after a pause
          rem.retryAt = Date.now() + 30000
          if (rem.done) setOlderTick((t) => t + 1)
          else window.setTimeout(() => setOlderTick((t) => t + 1), 30000)
          return
        }
        prependOlder(older)
        grew = true
      })
      .catch(() => {})
      .finally(() => {
        loadingOlderRef.current = false
        if (grew) setOlderTick((t) => t + 1)
      })
  }, [nearStart, baseBars, bars.length, timeframe, olderTick])

  // A strategy is checked on everything stored for the symbol: load all older stored candles at once (store only, no API).
  useEffect(() => {
    const rem = remoteRef.current
    if (!strategyScope || !rem || loadingOlderRef.current || baseBars.length === 0) return
    if (pendingRef.current || rem.step !== nativeStep(rem.id, timeframe)) return
    if (initKeyRef.current === null || baseBars.length >= HISTORY_MAX_BARS) return
    const first = rawBarsRef.current[0]?.time
    if (first === undefined) return
    loadingOlderRef.current = true
    let grew = false
    void storedBefore(rem, first)
      .then((older) => {
        if (remoteRef.current !== rem || rawBarsRef.current[0]?.time !== first) return
        const room = HISTORY_MAX_BARS - rawBarsRef.current.length
        if (older.length === 0 || room <= 0) return
        prependOlder(older.slice(-room))
        grew = true
      })
      .catch(() => {})
      .finally(() => {
        loadingOlderRef.current = false
        if (grew) setOlderTick((t) => t + 1)
      })
  }, [strategyScope, baseBars, timeframe, olderTick])

  // Tell the user once per symbol and step when the view reaches the oldest candle that can be loaded.
  useEffect(() => {
    const rem = remoteRef.current
    if (!rem || baseBars.length === 0 || initKeyRef.current === null) return
    const capped = baseBars.length >= HISTORY_MAX_BARS
    if (!(rem.done || capped) || !pastStart) return
    if (endShownRef.current === rem.key) return
    endShownRef.current = rem.key
    setEndOpenKey(rem.key)
  }, [pastStart, baseBars, olderTick])

  return { seamsAt, hasSaved, showSaved }
}
