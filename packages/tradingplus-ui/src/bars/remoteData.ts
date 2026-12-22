import { market } from '@tradingplus/data-adapters'
import type { Bar } from '@tradingplus/data-adapters'
import { DEMO_NAME, demoBars } from './demoData'
import { deleteDataset, getActiveDataset, listDatasets, loadDataset } from '../data/datasetStore'
import { newerBars, olderBars, openWindow } from './barRepo'
import type { Remote } from './barRepo'
import { local } from '../data'

// A provider that bumps DataProvider.cacheEpoch (its old cached bars were wrong and merging never removes them) gets
// its caches dropped once; they refetch clean.
async function purgeStaleCaches(): Promise<void> {
  const FLAG = 'cacheEpoch.'
  try {
    const stale = market
      .cacheEpochs()
      .filter((e) => local.getNumber(FLAG + e.providerId, 0) < e.epoch)
    if (stale.length === 0) return
    for (const d of await listDatasets()) {
      if (stale.some((e) => d.name.startsWith(e.providerId + ':'))) await deleteDataset(d.name)
    }
    for (const e of stale) local.setNumber(FLAG + e.providerId, e.epoch)
  } catch {
    // storage unavailable: keep caches
  }
}

// Remote (the cached provider chart) lives in barRepo.ts so the repository does not import this module.
export type { Remote } from './barRepo'

export interface Boot {
  name: string
  bars: Bar[]
  remote: Remote | null
  /** offline fallback: synthetic candles that tick like a live feed until a provider connects */
  demo?: boolean
}

// Providers return a limited number of candles per request: first load and each older chunk = one request.
export const LATEST_BARS = 1000

// Cache key: the instrument id, plus '@step' for steps other than 1m.
const remoteKey = (id: string, step: number = 60) => id + (step === 60 ? '' : '@' + step)

export function nativeStep(id: string, tf: number): number {
  return market.nativeStep(id, tf || 60)
}

export function makeRemote(id: string, step: number = 60): Remote | null {
  return market.known(id) ? { id, step, key: remoteKey(id, step), done: false } : null
}

// 'binance:BTCUSDT' or 'binance:BTCUSDT@900' -> Remote; anything else (imported file names) -> null.
export function parseKey(key: string): Remote | null {
  const i = key.indexOf(':')
  if (i < 0) return null
  const at = key.indexOf('@', i)
  const step = at < 0 ? 60 : Number(key.slice(at + 1))
  if (!(step >= 60)) return null
  return makeRemote(at < 0 ? key : key.slice(0, at), step)
}

// Newest `count` stored bars only (null when nothing is stored). Never the whole dataset.
async function openCached(remote: Remote, count: number): Promise<Bar[] | null> {
  const info = (await listDatasets()).find((d) => d.name === remote.key)
  return info && info.count >= 2 ? openWindow(remote, count) : null
}

// Candles from the last stored one (re-fetched: it may have been still forming) up to now.
// Fetched from the API and appended to the dataset by the repository (barRepo.ts) before it is returned.
export function loadNewer(remote: Remote, last: number): Promise<Bar[]> {
  return newerBars(remote, last)
}

// A reported end of history is remembered per cache key with the oldest bar it applies to, so it is never requested
// again; a dropped and refetched cache starts at another bar and asks anew.
const END_KEY = 'historyEnd'

type Ends = Record<string, { first: number; end: 'limit' | 'start' }>

function readEnds(): Ends {
  return local.getObject<Ends>(END_KEY, {})
}

// One chunk of `count` bars strictly before `first` (epoch seconds of the oldest stored bar).
export async function loadOlder(remote: Remote, first: number, count: number) {
  // the repository serves older bars from the stored dataset first, and asks the API only when the store is exhausted
  return olderBars(remote, first, count, async (f, c) => {
    const known = readEnds()[remote.key]
    if (known?.first === f) return { bars: [] as Bar[], end: known.end }
    const got = await market.older(remote.id, remote.step, f, c)
    if (got.end) {
      const oldest = Math.min(f, got.bars[0]?.time ?? f)
      try {
        const ends = { ...readEnds(), [remote.key]: { first: oldest, end: got.end } }
        local.setObject(END_KEY, ends)
      } catch {
        // storage unavailable: remembered for this session only
      }
    }
    return got
  })
}

// Startup: last opened symbol (cache first, 1m), else the first default instrument.
// First window of a stored or fresh symbol: INITIAL_CANDLES candles of the current step, the rest loads on demand.
export const INITIAL_CANDLES = 1000

export async function bootstrap(prepare?: () => Promise<void>): Promise<Boot> {
  await purgeStaleCaches()
  await prepare?.().catch(() => {})
  const active = await getActiveDataset()
  if (active) {
    const rem = parseKey(active)
    if (rem) {
      const one = makeRemote(rem.id)
      const cached = one ? await openCached(one, INITIAL_CANDLES) : null
      if (one && cached) return { name: one.id, bars: cached, remote: one }
    } else {
      const d = await loadDataset(active)
      if (d && d.bars.length >= 2) return { name: d.name, bars: d.bars, remote: null }
    }
  }
  try {
    const rem = makeRemote(market.defaults()[0] ?? '')
    if (!rem) throw new Error('no data provider registered')
    const bars = await openWindow(rem, INITIAL_CANDLES)
    if (bars.length < 2) throw new Error('provider returned no data')
    return { name: rem.id, bars, remote: rem }
  } catch {
    // no data yet (proxy not running, offline): show the app on demo candles; the proxy window opens by itself
    return { name: DEMO_NAME, bars: demoBars(), remote: null, demo: true }
  }
}
