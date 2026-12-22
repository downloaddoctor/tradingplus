import { useEffect, useRef } from 'react'
import { tabShown } from '../data'
import { useStore } from '../state/store'
import type { MutableRefObject } from 'react'
import type { Bar } from '@tradingplus/data-adapters'
import { liveFeed } from '../bars/barRepo'
import type { Remote } from '../bars/barRepo'
import { demoTick } from '../bars/demoData'

// Keeps the open chart moving: polling while Live is on, the provider stream, the minute refresh with
// Live off, and the demo ticker. All of it stops during replay and, without price alerts, while the tab is hidden.
export function useLiveFeed({
  liveMode,
  replayActive,
  streamKey,
  remoteRef,
  rawBarsRef,
  demoRef,
  closeGaps,
  setBaseBars,
  syncRemote
}: {
  liveMode: boolean
  replayActive: boolean
  // changes with the open symbol and step
  streamKey: string
  remoteRef: MutableRefObject<Remote | null>
  rawBarsRef: MutableRefObject<Bar[]>
  demoRef: MutableRefObject<boolean>
  closeGaps: (bars: Bar[]) => Bar[]
  setBaseBars: (bars: Bar[]) => void
  syncRemote: (auto?: boolean) => Promise<void>
}) {
  const streamUpRef = useRef(false)
  // A hidden tab does not poll, except while the open symbol has a price alert: alerts fire only from the open page.
  const polling = () =>
    tabShown() || useStore.getState().priceAlerts.some((a) => a.symbol === remoteRef.current?.id)

  // Live feed: while Live is on and a provider symbol is open, poll every 5s for candles after the last stored
  // one (real data, no simulation), append and persist. Disabled during replay.
  useEffect(() => {
    if (!liveMode || replayActive) return
    // while the live socket is up it delivers the candles; polling stays as the fallback when it is down
    const id = window.setInterval(() => {
      if (!streamUpRef.current && polling()) void syncRemote(true)
    }, 5000)
    return () => window.clearInterval(id)
  }, [liveMode, replayActive])

  // Live stream of the chart symbol, from whatever its provider declares (DataProvider.live), independent of the Live
  // toggle. Every (re)connect runs syncRemote to fill anything missed meanwhile.
  useEffect(() => {
    // a closed socket reports nothing, so clear the flag or symbols without a stream would never poll
    streamUpRef.current = false
    const rem = remoteRef.current
    // null for providers without a stream, and for daily+ steps of tick feeds (they do not align to a tick bucket)
    const feed = rem ? liveFeed(rem) : null
    if (replayActive || !rem || !feed) return
    // ticks carry no volume or exact OHLC, so a minute poll reconciles the forming bar
    const reconcile = feed.ticks
      ? window.setInterval(() => {
          if (polling()) void syncRemote(true)
        }, 60000)
      : 0
    let lastFix = 0
    const stop = feed.open(
      () => (remoteRef.current === rem ? rawBarsRef.current : null),
      (next) => {
        rawBarsRef.current = next
        setBaseBars(closeGaps(next))
      },
      () => {
        if (Date.now() - lastFix > 5000) {
          lastFix = Date.now()
          void syncRemote()
        }
      },
      (up) => {
        streamUpRef.current = up
        if (up) void syncRemote()
      }
    )
    return () => {
      window.clearInterval(reconcile)
      stop()
    }
  }, [streamKey, replayActive])

  // Live off: a provider chart without a connected stream still refreshes its forming candle every minute.
  useEffect(() => {
    if (liveMode || replayActive) return
    // aligned to the wall-clock minute change (+0.3 s), so the new candle lands as the countdown ends
    let id = 0
    const tick = () => {
      if (!streamUpRef.current && polling()) void syncRemote(true)
      id = window.setTimeout(tick, 60000 - (Date.now() % 60000) + 300)
    }
    id = window.setTimeout(tick, 60000 - (Date.now() % 60000) + 300)
    return () => window.clearTimeout(id)
  }, [liveMode, replayActive])

  // Demo feed: moves the last candle and opens a new one every minute, like a live stream.
  useEffect(() => {
    if (!demoRef.current || replayActive) return
    const id = window.setInterval(() => {
      if (!demoRef.current || remoteRef.current || !polling()) return
      const next = demoTick(rawBarsRef.current)
      rawBarsRef.current = next
      setBaseBars(closeGaps(next))
    }, 700)
    return () => window.clearInterval(id)
  }, [replayActive])
}
