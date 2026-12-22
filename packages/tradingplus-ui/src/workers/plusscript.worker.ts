/// <reference lib="webworker" />

import { execute, ResumeRing } from '@tradingplus/lang'
import type { SeriesData } from '@tradingplus/lang'

// Live and replay keep VM snapshots taken at the start of recent last bars, so a tick or a
// replay step only re-runs from the nearest snapshot (the last bar), and stepping back resumes
// from an earlier snapshot. Valid while script, inputs and every bar before the snapshot stay the same.
// live only resumes forward, so its ring keeps no checkpoints; replay steps back and needs them
// One live ring per session key (source, inputs, syminfo, first bar time), so switching back to a symbol or interval
// resumes from its own snapshot. Least recently used rings are dropped.
const MAX_LIVE_RINGS = 16
const liveRings = new Map<string, ResumeRing>()
function liveRingFor(key: string): ResumeRing {
  let r = liveRings.get(key)
  if (r) liveRings.delete(key)
  else r = new ResumeRing(false)
  liveRings.set(key, r)
  if (liveRings.size > MAX_LIVE_RINGS) liveRings.delete(liveRings.keys().next().value as string)
  return r
}
const replayRing = new ResumeRing()

function sessionKey(
  source: string,
  inputs: Record<string, number | string> | undefined,
  syminfo: { mintick?: number; ticker?: string } | undefined,
  d: SeriesData,
  rt0?: number
): string {
  return [
    source,
    JSON.stringify(inputs ?? {}),
    JSON.stringify(syminfo ?? {}),
    rt0 ?? d.time[0]
  ].join('\u0000')
}

self.onmessage = (
  e: MessageEvent<{
    source: string
    data?: SeriesData
    selfCheck?: boolean
    live?: boolean
    rt0?: number
    full?: boolean
    tail?: boolean
    replay?: boolean
    inputs?: Record<string, number | string>
    syminfo?: { mintick?: number; ticker?: string }
  }>
) => {
  let ring = replayRing
  try {
    const live = e.data.live ?? false
    // Replay keeps its own ring; the live ring is untouched meanwhile, so leaving replay resumes from the live snapshot.
    if (!e.data.replay) replayRing.clear()
    // Indicator runners send Float64Array columns (cheap to clone); the VM wants plain arrays.
    // The VM only indexes and reads .length, so typed-array columns are used as-is (no Array.from copy).
    const d = e.data.data
    const key =
      live && d && d.close.length > 2
        ? sessionKey(e.data.source, e.data.inputs, e.data.syminfo, d, e.data.rt0)
        : null
    ring = e.data.replay ? replayRing : key ? liveRingFor(key) : new ResumeRing(false)
    const n = d ? d.close.length : 0
    const hit = key && d ? ring.take(key, d) : undefined
    if (!hit) ring.clear()
    const r = execute(e.data.source, d, {
      live,
      inputs: e.data.inputs,
      syminfo: e.data.syminfo,
      snapshot: key !== null && (!hit || n > hit.n),
      resume: hit?.snap
    })
    if (key && d && r.session) ring.put(key, d, r.session)
    if (!live) ring.clear()
    const {
      results,
      hlines,
      series: rawSeries,
      bgcolors,
      inputs,
      fills,
      alerts,
      shapes,
      draws,
      overlay,
      trades,
      openPos
    } = r
    // Plot series values become Float64Array so their buffers can be transferred to the main
    // thread (zero-copy) instead of structured-cloning boxed numbers on every result.
    const transfer: ArrayBuffer[] = []
    // Live resume: only the bars from the snapshot on can differ from the previous reply, so send just that tail.
    // The main thread stitches it onto its last result and asks for a full reply (full=true) when it cannot.
    const tailFrom =
      e.data.tail && live && !e.data.replay && !e.data.full && hit ? Math.max(0, hit.n - 1) : 0
    const series = rawSeries.map((s) => {
      const values = Float64Array.from(tailFrom > 0 ? s.values.slice(tailFrom) : s.values)
      transfer.push(values.buffer)
      return { ...s, values, colors: tailFrom > 0 ? s.colors?.slice(tailFrom) : s.colors }
    })
    self.postMessage(
      {
        ok: true,
        output: [
          ...(results.length > 200 ? [`... ${results.length - 200} earlier lines omitted`] : []),
          ...results.slice(-200)
        ],
        hlines,
        series,
        tailFrom,
        bgcolors,
        inputs,
        fills,
        alerts,
        shapes,
        draws,
        overlay,
        trades,
        openPos,
        selfCheck: e.data.selfCheck ?? false
      },
      transfer
    )
  } catch (err) {
    ring.clear()
    self.postMessage({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      selfCheck: e.data.selfCheck ?? false
    })
  }
}
