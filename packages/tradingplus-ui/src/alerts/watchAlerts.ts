import { useEffect } from 'react'
import { BoundedMap, applyUpdate, market } from '@tradingplus/data-adapters'
import type { Bar, LiveUpdate } from '@tradingplus/data-adapters'
import { aggregateBars } from '@tradingplus/chart-engine'
import { firePriceToast } from './toastEvents'
import { alertHit, alertMessage } from './priceAlertMeta'
import { DEFAULT_CHART_ID } from '../state/chartId'
import { useStore } from '../state/store'
import type { PriceAlert, ScriptIndicator } from '../state/store'

// Alerts for instruments that are NOT on the chart, for any provider with a live stream (market.stream).
// The chart symbol is handled by usePriceAlerts and the script indicator runners; this module covers the rest:
// - price alerts of any other instrument, from its 1m feed
// - script indicators with ScriptIndicator.watch, from a feed at the native step of the chart timeframe; the script
//   runs in one shared worker when a bucket of that timeframe closes or at most every THROTTLE_MS while it forms;
//   alerts on bars newer than a per-(indicator, instrument) watermark toast
// A feed = one bar cache (seeded once over REST) patched by one stream; it exists only while something watches it.

const MAX_BARS = 1000
// price alerts only need the newest candles as a baseline
const PRICE_BARS = 10
const THROTTLE_MS = 10000
const EVERY_MS = 60000
// separator of composite keys: instrument ids may contain ':' and '|'
const SEP = '\n'

export const HAS_ALERT = /\balert(condition)?\s*\(/

interface Feed {
  id: string
  step: number
  bars: Bar[]
  seeding: boolean
  seededAt: number
  up: boolean
  close: () => void
}

interface Reply {
  ok: boolean
  alerts?: { bar: number; title: string }[]
}

// what is watched right now (set by apply)
let curTf = 60
let priceIds = new Set<string>()
let indIds = new Set<string>()

const feeds = new Map<string, Feed>()
const priceState = new Map<string, { time: number; close: number; high: number; low: number }>()
const everyFired = new BoundedMap<string, number>(256, EVERY_MS)
const indState = new Map<string, { mark: number; keys: Map<string, number> }>()
const runAt = new Map<string, number>()
const running = new Set<string>()

let worker: Worker | null = null
let chain: Promise<unknown> = Promise.resolve()

// Runs one script on one bar set in the shared worker; jobs are serialized, a hung script is cut after 20 s.
function ask(source: string, inputs: Record<string, number | string>, bars: Bar[]): Promise<Reply> {
  const job = chain.then(
    () =>
      new Promise<Reply>((resolve) => {
        const w = (worker ??= new Worker(
          new URL('../workers/plusscript.worker.ts', import.meta.url),
          { type: 'module' }
        ))
        const finish = (r: Reply) => {
          window.clearTimeout(timer)
          w.onmessage = null
          w.onerror = null
          resolve(r)
        }
        const timer = window.setTimeout(() => {
          w.terminate()
          if (worker === w) worker = null
          finish({ ok: false })
        }, 20000)
        w.onmessage = (e: MessageEvent<Reply>) => finish(e.data)
        w.onerror = () => finish({ ok: false })
        w.postMessage({
          source,
          live: false,
          inputs,
          data: {
            time: Float64Array.from(bars, (b) => b.time),
            open: Float64Array.from(bars, (b) => b.open),
            high: Float64Array.from(bars, (b) => b.high),
            low: Float64Array.from(bars, (b) => b.low),
            close: Float64Array.from(bars, (b) => b.close),
            volume: Float64Array.from(bars, (b) => b.volume ?? 0)
          }
        })
      })
  )
  chain = job
  return job
}

function watched(i: ScriptIndicator): boolean {
  return (
    !i.hidden &&
    !!i.watch?.length &&
    HAS_ALERT.test(i.source) &&
    (i.chartId ?? DEFAULT_CHART_ID) === DEFAULT_CHART_ID
  )
}

// ---- price alerts ----

function onPrice(id: string, bar: Bar): void {
  let before = priceState.get(id)
  priceState.set(id, { time: bar.time, close: bar.close, high: bar.high, low: bar.low })
  // state left over from a long outage: reseed instead of replaying a gap
  if (before && bar.time - before.time > 600) before = undefined
  if (!before) return
  let high = Math.max(before.close, bar.close)
  let low = Math.min(before.close, bar.close)
  const same = before.time === bar.time
  if (!same || bar.high > before.high) high = Math.max(high, bar.high)
  if (!same || bar.low < before.low) low = Math.min(low, bar.low)
  const now = Date.now()
  const { priceAlerts, removePriceAlert } = useStore.getState()
  for (const a of priceAlerts as PriceAlert[]) {
    if (a.symbol !== id) continue
    if (a.expires && now > a.expires) {
      removePriceAlert(a.id)
      continue
    }
    if (!alertHit(a, before.close, bar.close, high, low)) continue
    if (a.trigger === 'every') {
      if (now - (everyFired.get(a.id) ?? 0) < EVERY_MS) continue
      everyFired.set(a.id, now)
    } else removePriceAlert(a.id)
    firePriceToast(alertMessage(a), id)
  }
}

// ---- indicator alerts ----

async function runIndicators(feed: Feed): Promise<void> {
  const { id } = feed
  if (feed.bars.length < 3 || running.has(id)) return
  const inds = useStore
    .getState()
    .scriptIndicators.filter((i) => watched(i) && i.watch?.includes(id))
  if (inds.length === 0) return
  running.add(id)
  try {
    const tf = curTf
    const bars = feed.step === tf ? feed.bars.slice() : aggregateBars(feed.bars, tf)
    if (bars.length < 3) return
    const lastT = bars[bars.length - 1].time
    const nowS = Math.floor(Date.now() / 1000)
    for (const ind of inds) {
      const r = await ask(ind.source, ind.inputs, bars)
      if (!r.ok || !r.alerts) continue
      const key = [ind.id, id, tf, ind.source.length].join(SEP)
      let s = indState.get(key)
      // first pass only records what is already there; the forming bar stays open for new alerts
      const seeded = !!s
      if (!s) {
        s = { mark: lastT - 1, keys: new Map() }
        indState.set(key, s)
      }
      const fresh: string[] = []
      for (let i = r.alerts.length - 1; i >= 0; i--) {
        const a = r.alerts[i]
        const b = bars[a.bar]
        if (!b) continue
        if (b.time <= s.mark) break
        const k = a.title + '@' + b.time
        if (s.keys.has(k)) continue
        s.keys.set(k, b.time)
        if (seeded && nowS - b.time <= tf * 3) fresh.push(a.title)
      }
      s.mark = lastT - 1
      for (const [k, t] of s.keys) if (t <= s.mark) s.keys.delete(k)
      for (const title of fresh.reverse()) firePriceToast(title, id)
    }
  } finally {
    running.delete(id)
  }
}

// ---- feeds ----

const usesIndicators = (f: Feed) => indIds.has(f.id) && f.step === market.nativeStep(f.id, curTf)

async function seed(feed: Feed): Promise<void> {
  if (feed.seeding) return
  feed.seeding = true
  feed.seededAt = Date.now()
  try {
    const needBars = usesIndicators(feed)
    // a price-only feed on a closed market cannot cross anything: no request, the stream's first update seeds it
    if (!needBars && (await market.info(feed.id).catch(() => null))?.open === false) return
    feed.bars = await market.latest(feed.id, feed.step, needBars ? MAX_BARS : PRICE_BARS)
  } catch {
    // retried by the next update
  } finally {
    feed.seeding = false
  }
  if (usesIndicators(feed)) void runIndicators(feed)
}

function onUpdate(feed: Feed, u: LiveUpdate): void {
  if (feed.seeding) return
  const next = applyUpdate(feed.bars, u, feed.step)
  if (next === 'resync' || feed.bars.length === 0) {
    if (Date.now() - feed.seededAt > THROTTLE_MS) void seed(feed)
    return
  }
  if (!next) return
  const grew = next.length > feed.bars.length
  feed.bars = next.slice(-MAX_BARS)
  const bar = feed.bars[feed.bars.length - 1]
  if (feed.step === 60 && priceIds.has(feed.id)) onPrice(feed.id, bar)
  if (!usesIndicators(feed)) return
  const closed =
    'bar' in u ? u.closed && (bar.time + feed.step) % curTf === 0 : grew && bar.time % curTf === 0
  const now = Date.now()
  if (closed || now - (runAt.get(feed.id) ?? 0) >= THROTTLE_MS) {
    runAt.set(feed.id, now)
    void runIndicators(feed)
  }
}

function openFeed(id: string, step: number): Feed | null {
  const stream = market.stream(id, step)
  if (!stream) return null
  const feed: Feed = {
    id,
    step,
    bars: [],
    seeding: false,
    seededAt: 0,
    up: false,
    close: () => {}
  }
  void seed(feed)
  let connected = false
  const stop = stream.open(
    (u) => onUpdate(feed, u),
    (up) => {
      // after a drop the cached bars may have a gap
      if (up && connected) void seed(feed)
      connected ||= up
    }
  )
  // tick feeds carry no volume or exact OHLC: refresh the cache every minute
  const refresh = stream.kind === 'ticks' ? window.setInterval(() => void seed(feed), EVERY_MS) : 0
  feed.close = () => {
    window.clearInterval(refresh)
    stop()
  }
  return feed
}

// Recomputes what to watch from the store, closes feeds nobody needs and opens the missing ones.
function apply(chartSymbol: string, tf: number): void {
  const st = useStore.getState()
  curTf = tf
  priceIds = new Set(st.priceAlerts.map((a) => a.symbol).filter((id) => id !== chartSymbol))
  indIds = new Set(
    st.scriptIndicators
      .filter(watched)
      .flatMap((i) => i.watch ?? [])
      .filter((id) => id !== chartSymbol)
  )
  const wanted = new Map<string, { id: string; step: number }>()
  const want = (id: string, step: number) => wanted.set(id + SEP + step, { id, step })
  for (const id of priceIds) want(id, 60)
  for (const id of indIds) want(id, market.nativeStep(id, tf))

  for (const [key, feed] of [...feeds]) {
    if (wanted.has(key)) continue
    feed.close()
    feeds.delete(key)
  }
  for (const id of [...priceState.keys()]) if (!priceIds.has(id)) priceState.delete(id)
  for (const key of [...indState.keys()]) {
    if (!indIds.has(key.split(SEP)[1])) indState.delete(key)
  }
  for (const [key, { id, step }] of wanted) {
    if (feeds.has(key)) continue
    const stream = market.stream(id, step)
    if (!stream) continue
    const open = [...feeds.values()].filter(
      (f) => market.stream(f.id, f.step)?.providerId === stream.providerId
    )
    if (open.length >= stream.maxSockets) continue
    const feed = openFeed(id, step)
    if (feed) feeds.set(key, feed)
  }
}

function shutdown(): void {
  for (const feed of feeds.values()) feed.close()
  feeds.clear()
  priceState.clear()
  indState.clear()
  worker?.terminate()
  worker = null
}

// Changes only when the set of instruments/indicators to watch changes, so other edits never touch the feeds.
function signature(
  pa: PriceAlert[],
  inds: ScriptIndicator[],
  chartSymbol: string,
  tf: number
): string {
  const parts = new Set<string>()
  for (const a of pa) if (a.symbol !== chartSymbol) parts.add('p' + a.symbol)
  for (const i of inds.filter(watched)) {
    for (const id of i.watch ?? []) {
      if (id !== chartSymbol) parts.add('i' + i.id + id + i.source.length)
    }
  }
  return parts.size ? tf + [...parts].sort().join(',') : ''
}

export function useWatchAlerts(chartSymbol: string, tf: number): void {
  const sig = useStore((s) => signature(s.priceAlerts, s.scriptIndicators, chartSymbol, tf))
  useEffect(() => {
    if (!sig) {
      shutdown()
      return
    }
    apply(chartSymbol, tf)
  }, [sig, chartSymbol, tf])
  useEffect(() => shutdown, [])
}
