import type { Bar } from '@tradingplus/data-adapters'
import { applyUpdate, market, mergeBars } from '@tradingplus/data-adapters'
import {
  appendBars,
  deleteDataset,
  listDatasets,
  loadDataset,
  loadDatasetBefore,
  loadDatasetTail,
  prependBars,
  saveDataset,
  setActiveDataset
} from '../data/datasetStore'

// An instrument streamed from a provider at one bar size (`step` seconds), addressed only by its instrument id. Its
// bars are cached in datasetStore under `key`, so each (instrument, step) is fetched once: later opens show the cache
// and fetch only the candles after the last stored one; panning back fetches only the candles before the first stored
// one. `done` = no older bars. Steps are native provider intervals (market.nativeStep); a timeframe the provider lacks
// uses the largest smaller native step that divides it, and the app aggregates the rest.
export interface Remote {
  id: string
  step: number
  key: string
  done: boolean
  end?: 'limit' | 'start'
  // empty older replies without a reported end: retried later, taken as the start only after several
  misses?: number
  retryAt?: number
}

// The data repository: the UI asks for a window of bars and never touches the store or the provider.
// Covered range = served from the dataset chunks; missing edge = fetched from the API, persisted, then served.
// The UI only ever holds the window it asked for; writes are incremental (append/prepend), never a full overwrite.

// cursor.start = index of the first loaded bar inside the stored dataset
const cursors = new Map<string, { start: number }>()

const stored = async (key: string) => (await listDatasets()).find((d) => d.name === key)

// A cache the newest window no longer reaches is set aside as its own block ('<key>~<first>'), so every dataset stays
// gapless. Panning back joins it again once fetched bars overlap it.
/** The set-aside block with bars before `first` that ends latest, or undefined. */
export async function archived(key: string, first: number) {
  return (await listDatasets())
    .filter((d) => d.name.startsWith(key + '~') && (d.first ?? Infinity) < first)
    .sort((a, b) => (b.last ?? 0) - (a.last ?? 0))[0]
}

// false = the cache must stay as it is (offline, or the block could not be copied)
async function refreshStale(remote: Remote, count: number, last: number): Promise<void> {
  let got: Bar[]
  try {
    got = await market.latest(remote.id, remote.step, count)
  } catch {
    return
  }
  if (got.length < 2) return
  if (got[0].time <= last) return appendBars(remote.key, got)
  const old = await loadDataset(remote.key)
  if (!old) return
  const name = remote.key + '~' + old.bars[0].time
  await saveDataset(name, old.bars)
  if ((await stored(name))?.count === old.bars.length) await saveDataset(remote.key, got)
  // saving a block made it the active dataset
  await setActiveDataset(remote.key)
}

/** Bars of the set-aside block before `first`, shown on request when the provider cannot fill the gap. */
export async function savedOlder(key: string, first: number): Promise<Bar[]> {
  const block = await archived(key, first)
  const old = block ? await loadDataset(block.name) : null
  return old ? old.bars.filter((b) => b.time < first) : []
}

/** Newest `count` bars (base-step bars): from the store when cached, else one API request that is saved first. */
export async function openWindow(remote: Remote, count: number, from?: number): Promise<Bar[]> {
  let info = await stored(remote.key)
  if (
    info &&
    info.count >= 2 &&
    (info.last ?? Infinity) < Date.now() / 1000 - remote.step * count
  ) {
    await refreshStale(remote, count, info.last ?? 0)
    info = await stored(remote.key)
  }
  if (info && info.count >= 2) {
    const w = await loadDatasetTail(remote.key, count)
    if (w && w.bars.length >= 2) {
      let bars = w.bars.slice(-count)
      let start = w.start + (w.bars.length - bars.length)
      // resume the window of the last visit: reload back to its first wall-clock bar, no margin, capped at 2x count
      let grew = false
      while (from !== undefined && start > 0 && bars[0].time > from && bars.length < count * 2) {
        const p = await loadDatasetBefore(remote.key, start, 500)
        if (!p || p.bars.length === 0) break
        bars = p.bars.concat(bars)
        start = p.start
        grew = true
      }
      if (grew && from !== undefined) {
        let i = 0
        while (i < bars.length - 2 && bars[i].time < from) i++
        bars = bars.slice(i)
        start += i
      }
      cursors.set(remote.key, { start })
      return bars
    }
  }
  const got = await market.latest(remote.id, remote.step, count)
  if (got.length >= 2) {
    // a stored history that could not be read just now is never overwritten by one window
    if (!info || info.count < 2) await saveDataset(remote.key, got, true)
    cursors.set(remote.key, { start: 0 })
  }
  return got
}

/** Everything stored for a provider chart (import merge needs more than the window on screen). */
export function fullHistory(remote: Remote) {
  return loadDataset(remote.key)
}

/** Every stored bar before `first`, read from the store only (no API call): a strategy is checked on all stored history. */
export async function storedBefore(remote: Remote, first: number): Promise<Bar[]> {
  const cur = cursors.get(remote.key)
  if (!cur || cur.start <= 0) return []
  const w = await loadDatasetBefore(remote.key, cur.start, cur.start)
  // an unreadable store is not an empty one: reject, so the caller retries later
  if (!w) {
    if (!(await stored(remote.key))) return []
    throw new Error('stored history unreadable')
  }
  cur.start = w.start
  return w.bars.filter((b) => b.time < first)
}

/** The live stream of a chart, or null. Closed candles are saved before the caller sees the next one. */
export function liveFeed(remote: Remote) {
  const stream = market.stream(remote.id, remote.step)
  if (!stream) return null
  return {
    ticks: stream.kind === 'ticks',
    // current() returns null once the chart shows something else
    open: (
      current: () => Bar[] | null,
      onBars: (bars: Bar[]) => void,
      onResync: () => void,
      onState: (up: boolean) => void
    ) =>
      stream.open((u) => {
        const bars = current()
        if (!bars) return
        const next = applyUpdate(bars, u, remote.step)
        if (next === 'resync') return onResync()
        if (!next) return
        onBars(next)
        if ('bar' in u && u.closed) void appendBars(remote.key, next.slice(-2))
      }, onState)
  }
}

/** Bars newer than `last` (the forming bar is re-fetched): fetched from the API, appended to the store, returned. */
export async function newerBars(remote: Remote, last: number): Promise<Bar[]> {
  const fresh = await market.newer(remote.id, remote.step, last)
  if (fresh.length > 0) await appendBars(remote.key, fresh)
  return fresh
}

/** Bars before the loaded window: from the store while it has them, then from the API (saved at the front). */
export async function olderBars(
  remote: Remote,
  first: number,
  count: number,
  fetchOlder: (first: number, count: number) => Promise<{ bars: Bar[]; end?: 'limit' | 'start' }>
): Promise<{ bars: Bar[]; end?: 'limit' | 'start' }> {
  const cur = cursors.get(remote.key)
  while (cur && cur.start > 0) {
    const w = await loadDatasetBefore(remote.key, cur.start, count)
    // an unreadable store is not the end of history: reject, so the caller retries later
    if (!w) {
      // a removed dataset has nothing left to serve: go on to the API
      if (!(await stored(remote.key))) break
      throw new Error('stored history unreadable')
    }
    cur.start = w.start
    const bars = w.bars.filter((b) => b.time < first)
    if (bars.length > 0) return { bars }
  }
  // the store is exhausted below the window: only now ask the API (the window then starts at index 0, so a
  // prepend keeps the cursor valid)
  const block = await archived(remote.key, first)
  const got = await fetchOlder(first, count)
  if (block && got.bars.length > 0 && got.bars[0].time <= (block.last ?? 0)) {
    const old = await loadDataset(block.name)
    if (old) {
      const joined = mergeBars(old.bars, got.bars, 'merge').filter((b) => b.time < first)
      await prependBars(remote.key, joined)
      if ((await stored(remote.key))?.first === joined[0].time) {
        await deleteDataset(block.name)
        const start = Math.max(0, joined.length - count)
        cursors.set(remote.key, { start })
        return { bars: joined.slice(start) }
      }
    }
  }
  if (got.bars.length > 0) await prependBars(remote.key, got.bars)
  return got
}
