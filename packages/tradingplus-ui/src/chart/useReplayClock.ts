import { useEffect } from 'react'
import type { MutableRefObject } from 'react'
import type { Bar } from '@tradingplus/chart-engine'
import { useStore } from '../state/store'
import { replayStep } from './replayFeed'

// Replay (M2.5): while playing, advance the replay cursor one 1m bar per tick (speed = ticks/s); stepping is clamped to the data.
export function useReplayClock(baseBars: Bar[], baseRef: MutableRefObject<Bar[]>): void {
  const replay = useStore((s) => s.replay)

  useEffect(() => {
    if (!replay.active || !replay.playing) return
    const id = window.setInterval(() => {
      const st = useStore.getState()
      const lastTime = baseRef.current[baseRef.current.length - 1].time
      const cur = st.replay.time
      const step = replayStep(baseRef.current)
      if (cur + step > lastTime) {
        st.setReplay({ playing: false })
        return
      }
      st.setReplay({ time: cur + step })
    }, 1000 / replay.speed)
    return () => window.clearInterval(id)
    // baseRef is a stable ref object
  }, [replay.active, replay.playing, replay.speed])

  // Replay stepping (keys/buttons) must never drift outside the data: clamp to first/last bar.
  useEffect(() => {
    if (!replay.active || baseBars.length < 2) return
    const first = Math.max(baseBars[1].time, replay.start ?? 0)
    const last = baseBars[baseBars.length - 1].time
    if (replay.time > last) useStore.getState().setReplay({ time: last, playing: false })
    else if (replay.time < first) useStore.getState().setReplay({ time: first })
  }, [replay.active, replay.time, replay.start, baseBars])
}
