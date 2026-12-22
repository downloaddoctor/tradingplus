import { mergeBars } from '@tradingplus/data-adapters'
import type { Bar } from '@tradingplus/data-adapters'
import { bus } from './events'
import { loadKv, saveKv } from './storage'
import { COLS, canEncode, pack, packDelta, unpack, unpackDelta } from './datasetCodec'

// Named imported datasets: chunked OPFS files (CHUNK bars per file) with IndexedDB fallback.
// kv 'dataset-index' = DatasetInfo[], 'dataset-active' = name, 'dataset-rows:<name>' = rows (idb store).
// OPFS layout: ds-<name>.<k>.bin per chunk k, ds-<name>#g<gen>.<k>.bin after a full rewrite (legacy single file
// ds-<name>.bin is converted on next save).
// Older history is prepended as extra segment files ds-<name>#p<id>.bin (DatasetInfo.pre, oldest first), so the
// stored chunks are never rewritten for it; a full save folds the segments back into chunks.
// Chunk encodings: raw = Float64 rows [t,o,h,l,c,v]; 'd1' (lossless) = Float64 header [n, baseTime],
// Int32 time deltas (padded to 8 bytes), then Float64 columns open/high/low/close/volume.
const INDEX = 'dataset-index'
const ACTIVE = 'dataset-active'
const CHUNK = 32768

interface Segment {
  id: number
  count: number
  enc: boolean
}

export interface DatasetInfo {
  name: string
  count: number
  store: 'opfs' | 'idb'
  // cheap header: lets saveDataset skip rewriting an unchanged dataset
  first?: number
  last?: number
  sig?: number
  // sig of all bars but the last: tail-only savers use it to keep the chunks before a corrected forming bar
  psig?: number
  // bars per chunk file; absent = legacy single file (opfs) or idb rows
  chunk?: number
  // chunk encoding; absent = raw Float64 rows
  enc?: 'd1'
  // prepended segments, oldest first; seq = last segment id used
  pre?: Segment[]
  seq?: number
  // chunk file generation: full rewrites go to new files and the index flips to them (crash safety)
  gen?: number
}

const chunkCount = (n: number) => Math.ceil(n / CHUNK)

// Strided fingerprint (<= 64 sampled bars + last): O(1) vs O(n), catches edits/merges in practice.
function fingerprint(bars: Bar[], n: number = bars.length): number {
  let h = n
  const step = Math.max(1, Math.floor(n / 64))
  for (let i = 0; i < n; i += step) h = (h * 31 + bars[i].close * 1009 + bars[i].time) % 1e12
  const l = bars[n - 1]
  if (l) h = (h * 31 + l.close * 1009 + l.time + (l.volume ?? 0)) % 1e12
  return h
}

const fileOf = (name: string) => 'ds-' + encodeURIComponent(name) + '.bin'
// '#' never occurs in an encoded name, so generations cannot collide with other datasets
const chunkFile = (name: string, k: number, gen = 0) =>
  'ds-' + encodeURIComponent(name) + (gen ? '#g' + gen : '') + '.' + k + '.bin'
const preFile = (name: string, id: number) => 'ds-' + encodeURIComponent(name) + '#p' + id + '.bin'
const preCount = (info: DatasetInfo) => (info.pre ?? []).reduce((n, s) => n + s.count, 0)

// every file of a chunked dataset, oldest bars first
function partsOf(info: DatasetInfo): { file: string; count: number; enc: boolean }[] {
  const out = (info.pre ?? []).map((s) => ({
    file: preFile(info.name, s.id),
    count: s.count,
    enc: s.enc
  }))
  const main = info.count - preCount(info)
  for (let k = 0; k < chunkCount(main); k++) {
    out.push({
      file: chunkFile(info.name, k, info.gen),
      count: Math.min(CHUNK, main - k * CHUNK),
      enc: !!info.enc
    })
  }
  return out
}
const rowsKey = (name: string) => 'dataset-rows:' + name

async function opfsRoot(): Promise<FileSystemDirectoryHandle | null> {
  try {
    return (await navigator.storage?.getDirectory?.()) ?? null
  } catch {
    return null
  }
}

// Reads chunks k0..k1 (inclusive) into one bar array.
async function readChunks(
  root: FileSystemDirectoryHandle,
  name: string,
  k0: number,
  k1: number,
  enc: boolean,
  gen = 0
): Promise<Bar[]> {
  const parts: Bar[][] = []
  let total = 0
  for (let k = k0; k <= k1; k++) {
    const file = await (await root.getFileHandle(chunkFile(name, k, gen))).getFile()
    const ab = await file.arrayBuffer()
    const part = enc ? unpackDelta(ab) : unpack(new Float64Array(ab))
    parts.push(part)
    total += part.length
  }
  if (parts.length === 1) return parts[0]
  const out: Bar[] = new Array(total)
  let at = 0
  for (const p of parts) {
    for (let i = 0; i < p.length; i++) out[at++] = p[i]
  }
  return out
}

async function readFile(
  root: FileSystemDirectoryHandle,
  file: string,
  enc: boolean
): Promise<Bar[]> {
  const ab = await (await (await root.getFileHandle(file)).getFile()).arrayBuffer()
  return enc ? unpackDelta(ab) : unpack(new Float64Array(ab))
}

// Bars [from, to) of a chunked dataset. A read up to the end keeps whatever the last file holds (an interrupted
// append may have left it longer than the index says).
async function readRange(
  root: FileSystemDirectoryHandle,
  info: DatasetInfo,
  from: number,
  to: number
): Promise<Bar[]> {
  const out: Bar[] = []
  const parts = partsOf(info)
  let at = 0
  for (let p = 0; p < parts.length && at < to; p++) {
    const part = parts[p]
    if (at + part.count > from) {
      const bars = await readFile(root, part.file, part.enc)
      const open = p === parts.length - 1 && to >= info.count
      const end = open ? bars.length : Math.min(bars.length, to - at)
      for (let i = Math.max(0, from - at); i < end; i++) out.push(bars[i])
    }
    at += part.count
  }
  return out
}

// createWritable replaces the file only on close, so one chunk write is atomic
async function writeChunk(
  root: FileSystemDirectoryHandle,
  name: string,
  k: number,
  gen: number,
  bars: Bar[],
  from: number,
  to: number,
  enc: boolean
): Promise<void> {
  const fh = await root.getFileHandle(chunkFile(name, k, gen), { create: true })
  const w = await fh.createWritable()
  await w.write(enc ? packDelta(bars, from, to) : pack(bars, from, to))
  await w.close()
}

async function removeChunks(
  root: FileSystemDirectoryHandle,
  name: string,
  from: number,
  to: number,
  gen: number
): Promise<void> {
  for (let k = from; k < to; k++) {
    try {
      await root.removeEntry(chunkFile(name, k, gen))
    } catch {
      // already gone
    }
  }
}

async function removeSegments(
  root: FileSystemDirectoryHandle,
  name: string,
  list: Segment[] = []
): Promise<void> {
  for (const s of list) {
    try {
      await root.removeEntry(preFile(name, s.id))
    } catch {
      // already gone
    }
  }
}

export async function listDatasets(): Promise<DatasetInfo[]> {
  const v = await loadKv<unknown>(INDEX, [])
  return Array.isArray(v) ? (v as DatasetInfo[]) : []
}

export async function getActiveDataset(): Promise<string | null> {
  return loadKv<string | null>(ACTIVE, null)
}

export async function setActiveDataset(name: string | null): Promise<void> {
  await saveKv(ACTIVE, name)
}

// Writes touch the shared index (read, modify, write): run them one at a time so concurrent saves never drop an entry.
// The web lock extends that across tabs.
const locked = <T>(job: () => Promise<T>): Promise<T> =>
  typeof navigator !== 'undefined' && navigator.locks
    ? (navigator.locks.request('tradingplus-datasets', job) as Promise<T>)
    : job()
let writeQueue: Promise<unknown> = Promise.resolve()
function serialized<T>(job: () => Promise<T>): Promise<T> {
  const next = () => locked(job)
  const run = writeQueue.then(next, next)
  writeQueue = run.catch(() => undefined)
  return run
}

/** `tailOnly`: the caller only ever changes the last stored bar and appends (or prepends) around it. */
export function saveDataset(name: string, bars: Bar[], tailOnly = false): Promise<'opfs' | 'idb'> {
  return serialized(() => saveDatasetNow(name, bars, tailOnly))
}

export function deleteDataset(name: string): Promise<void> {
  return serialized(() => deleteDatasetNow(name))
}

async function saveDatasetNow(
  name: string,
  bars: Bar[],
  tailOnly: boolean
): Promise<'opfs' | 'idb'> {
  const n = bars.length
  const first = bars[0]?.time ?? 0
  const last = bars[n - 1]?.time ?? 0
  const sig = fingerprint(bars)
  const prev = (await listDatasets()).find((d) => d.name === name)
  if (prev && prev.count === n && prev.first === first && prev.last === last && prev.sig === sig) {
    // unchanged: no pack (6xNx8 bytes), no rewrite
    await saveKv(ACTIVE, name)
    return prev.store
  }
  let store: 'opfs' | 'idb' = 'idb'
  let enc = false
  const oldGen = prev?.gen ?? 0
  let gen = oldGen
  const root = await opfsRoot()
  if (root) {
    try {
      // Unchanged stored prefix (same first bar + prefix fingerprint): only the chunk holding the first
      // changed bar and the new chunks are written, O(new bars) instead of O(n).
      let kept = 0
      if (prev && prev.store === 'opfs' && prev.chunk === CHUNK && prev.first === first) {
        if (prev.count > 0 && prev.count < n && prev.sig === fingerprint(bars, prev.count))
          kept = prev.count
        else if (
          tailOnly &&
          prev.count > 1 &&
          prev.count <= n &&
          prev.psig === fingerprint(bars, prev.count - 1)
        )
          kept = prev.count - 1
      }
      // segments shift the chunk boundaries: rewrite everything
      if (prev?.pre) kept = 0
      let appendOk = kept > 0
      let startBar = Math.floor(kept / CHUNK) * CHUNK
      enc = canEncode(bars, startBar, n)
      if (appendOk && !!prev?.enc !== enc) {
        // encoding changed: the untouched prefix chunks would be in the wrong format
        appendOk = false
        startBar = 0
        enc = canEncode(bars, 0, n)
      }
      // a rewrite from the first chunk goes to new files: the stored copy stays whole until the index flips
      if (startBar === 0 && prev?.chunk) gen = oldGen + 1
      for (let k = startBar / CHUNK; k < chunkCount(n); k++) {
        const to = Math.min(n, (k + 1) * CHUNK)
        await writeChunk(root, name, k, gen, bars, k * CHUNK, to, enc)
      }
      store = 'opfs'
    } catch {
      // fall through to IndexedDB
    }
  }
  // rows that could not be stored must not replace the copy the index points at
  if (store === 'idb' && !(await saveKv(rowsKey(name), pack(bars)))) return prev?.store ?? store
  const list = (await listDatasets()).filter((d) => d.name !== name)
  list.push({
    name,
    count: n,
    store,
    first,
    last,
    sig,
    psig: n > 1 ? fingerprint(bars, n - 1) : undefined,
    chunk: store === 'opfs' ? CHUNK : undefined,
    enc: store === 'opfs' && enc ? 'd1' : undefined,
    gen: store === 'opfs' && gen ? gen : undefined
  })
  if (await saveKv(INDEX, list)) {
    // the new copy is committed: drop what it replaced
    if (store === 'opfs') await saveKv(rowsKey(name), null)
    if (root) await removeSegments(root, name, prev?.pre)
    if (root && prev?.store === 'opfs') {
      if (!prev.chunk) {
        try {
          await root.removeEntry(fileOf(name))
        } catch {
          // none
        }
      } else {
        const keep = store === 'opfs' && gen === oldGen ? chunkCount(n) : 0
        await removeChunks(root, name, keep, chunkCount(prev.count), oldGen)
      }
    }
  }
  await saveKv(ACTIVE, name)
  return store
}

/** Adds bars copied from elsewhere: stored bars win, the active dataset stays. Returns how many were added. */
export function mergeDataset(name: string, incoming: Bar[]): Promise<number> {
  return serialized(async () => {
    const active = await getActiveDataset()
    const info = (await listDatasets()).find((d) => d.name === name)
    let bars = incoming
    let had = 0
    if (info) {
      // never overwrite a dataset that could not be read
      const all = await loadAll(info)
      if (!all) return 0
      had = all.length
      bars = mergeBars(incoming, all, 'merge')
    }
    const added = bars.length - had
    if (added > 0) {
      await saveDatasetNow(name, bars, false)
      await saveKv(ACTIVE, active)
    }
    return added
  })
}

async function loadAll(info: DatasetInfo): Promise<Bar[] | null> {
  if (info.store === 'opfs') {
    const root = await opfsRoot()
    if (!root) return null
    if (info.chunk) return readRange(root, info, 0, info.count)
    const file = await (await root.getFileHandle(fileOf(info.name))).getFile()
    return unpack(new Float64Array(await file.arrayBuffer()))
  }
  const rows = await loadKv<Float64Array | null>(rowsKey(info.name), null)
  return rows ? unpack(rows) : null
}

/** Bytes stored per dataset: real OPFS file sizes (chunks or legacy file), count x 48 bytes estimate for IndexedDB rows. */
export function datasetSizes(): Promise<Record<string, number>> {
  return serialized(async () => {
    const out: Record<string, number> = {}
    const root = await opfsRoot()
    for (const info of await listDatasets()) {
      let bytes = info.count * COLS * 8
      if (info.store === 'opfs' && root) {
        try {
          let sum = 0
          const names = info.chunk ? partsOf(info).map((p) => p.file) : [fileOf(info.name)]
          for (const f of names) sum += (await (await root.getFileHandle(f)).getFile()).size
          bytes = sum
        } catch {
          // files missing: keep the estimate
        }
      }
      out[info.name] = bytes
    }
    return out
  })
}

// Reads share the write queue, so a rewrite never removes files under a reader.
export function loadDataset(name?: string): Promise<{ name: string; bars: Bar[] } | null> {
  return serialized(() => loadDatasetNow(name))
}

async function loadDatasetNow(name?: string): Promise<{ name: string; bars: Bar[] } | null> {
  const target = name ?? (await getActiveDataset())
  if (!target) return null
  const info = (await listDatasets()).find((d) => d.name === target)
  if (!info) return null
  try {
    const bars = await loadAll(info)
    return bars ? { name: target, bars } : null
  } catch {
    return null
  }
}

export interface DatasetWindow {
  name: string
  bars: Bar[]
  // index of bars[0] in the full dataset; total = full bar count
  start: number
  total: number
}

/** Newest ~maxBars bars (chunk aligned). Legacy/idb datasets load whole and slice. */
export function loadDatasetTail(name: string, maxBars: number): Promise<DatasetWindow | null> {
  return serialized(() => loadDatasetTailNow(name, maxBars))
}

async function loadDatasetTailNow(name: string, maxBars: number): Promise<DatasetWindow | null> {
  const info = (await listDatasets()).find((d) => d.name === name)
  if (!info) return null
  try {
    const root = info.store === 'opfs' ? await opfsRoot() : null
    if (root && info.chunk && info.count > 0) {
      // start on a file boundary
      const want = Math.max(0, info.count - maxBars)
      let start = 0
      for (const p of partsOf(info)) {
        if (start + p.count > want) break
        start += p.count
      }
      const bars = await readRange(root, info, start, info.count)
      return { name, bars, start, total: info.count }
    }
    const all = await loadAll(info)
    return all ? { name, bars: all, start: 0, total: info.count } : null
  } catch {
    return null
  }
}

/** Up to maxBars bars immediately before `start`, for panning into older history. */
export function loadDatasetBefore(
  name: string,
  start: number,
  maxBars: number
): Promise<DatasetWindow | null> {
  return serialized(() => loadDatasetBeforeNow(name, start, maxBars))
}

async function loadDatasetBeforeNow(
  name: string,
  start: number,
  maxBars: number
): Promise<DatasetWindow | null> {
  const info = (await listDatasets()).find((d) => d.name === name)
  if (!info || start <= 0) return null
  const from = Math.max(0, start - maxBars)
  try {
    const root = info.store === 'opfs' ? await opfsRoot() : null
    if (root && info.chunk) {
      const bars = await readRange(root, info, from, start)
      return { name, bars, start: from, total: info.count }
    }
    const all = await loadAll(info)
    return all ? { name, bars: all.slice(from, start), start: from, total: info.count } : null
  } catch {
    return null
  }
}

// Incremental writes for the data repository: the UI holds only a window, so a save must never be a full overwrite.
// Both fall back to a full read + saveDatasetNow when the dataset is not a chunked OPFS one (legacy or IndexedDB).
async function chunkedInfo(name: string) {
  const info = (await listDatasets()).find((d) => d.name === name)
  const root = await opfsRoot()
  if (!info || !root || info.store !== 'opfs' || info.chunk !== CHUNK || info.count === 0) {
    return { info, root: null }
  }
  return { info, root }
}

async function writeIndex(info: DatasetInfo): Promise<boolean> {
  const list = (await listDatasets()).filter((d) => d.name !== info.name)
  list.push(info)
  return saveKv(INDEX, list)
}

// a failed candle write is reported, and still rejects for the caller
const reported = (name: string, job: () => Promise<void>): Promise<void> =>
  job().catch((error) => {
    bus.error.emit({ area: 'opfs', key: name, error, op: 'write' })
    throw error
  })

/** Adds bars after the stored ones (equal times are replaced). Rewrites only the last chunk and new chunks. */
export function appendBars(name: string, incoming: Bar[]): Promise<void> {
  return serialized(() => reported(name, () => appendBarsNow(name, incoming)))
}

async function appendBarsNow(name: string, incoming: Bar[]): Promise<void> {
  if (incoming.length === 0) return
  const { info, root } = await chunkedInfo(name)
  // a dropped dataset is not recreated from a few live bars
  if (!info) return
  const full = async () => {
    // never overwrite a dataset that could not be read
    const all = await loadAll(info)
    if (all) await saveDatasetNow(name, mergeBars(all, incoming, 'merge'), false)
  }
  if (!root) return full()
  const enc = !!info.enc
  const before = preCount(info)
  const k0 = chunkCount(info.count - before) - 1
  const tail = await readChunks(root, name, k0, k0, enc, info.gen)
  if (incoming[0].time < tail[0].time) return full()
  const merged = mergeBars(tail, incoming, 'merge')
  if (enc && !canEncode(merged, 0, merged.length)) return full()
  for (let j = 0; j * CHUNK < merged.length; j++) {
    const to = Math.min(merged.length, (j + 1) * CHUNK)
    await writeChunk(root, name, k0 + j, info.gen ?? 0, merged, j * CHUNK, to, enc)
  }
  await writeIndex({
    ...info,
    count: before + k0 * CHUNK + merged.length,
    last: merged[merged.length - 1].time,
    sig: undefined,
    psig: undefined
  })
}

/** Adds bars before the stored ones (bars at or after the first stored bar are ignored). Writes only new segment files. */
export function prependBars(name: string, older: Bar[]): Promise<void> {
  return serialized(() => reported(name, () => prependBarsNow(name, older)))
}

async function prependBarsNow(name: string, olderIn: Bar[]): Promise<void> {
  const { info, root } = await chunkedInfo(name)
  if (!info) return
  const older = olderIn.filter((b) => b.time < (info.first ?? Infinity))
  if (older.length === 0) return
  if (!root) {
    const all = await loadAll(info)
    if (all) await saveDatasetNow(name, mergeBars(all, older, 'merge'), false)
    return
  }
  let rest = info.pre ?? []
  let seq = info.seq ?? 0
  let bars = older
  // a small oldest segment is merged into the new one, so panning back does not pile up tiny files
  const head = rest[0]
  const replaced = head && head.count + older.length <= CHUNK ? head : undefined
  if (replaced) {
    bars = older.concat(await readFile(root, preFile(name, replaced.id), replaced.enc))
    rest = rest.slice(1)
  }
  const added: Segment[] = []
  // cut from the newest end, so only the oldest segment is partial
  for (let to = bars.length; to > 0; to -= CHUNK) {
    const from = Math.max(0, to - CHUNK)
    const enc = canEncode(bars, from, to)
    const id = ++seq
    const w = await (await root.getFileHandle(preFile(name, id), { create: true })).createWritable()
    await w.write(enc ? packDelta(bars, from, to) : pack(bars, from, to))
    await w.close()
    added.unshift({ id, count: to - from, enc })
  }
  // new files only: the stored copy stays valid until the index flips
  const committed = await writeIndex({
    ...info,
    pre: [...added, ...rest],
    seq,
    count: info.count + older.length,
    first: older[0].time,
    sig: undefined,
    psig: undefined
  })
  if (committed && replaced) await removeSegments(root, name, [replaced])
}

async function deleteDatasetNow(name: string): Promise<void> {
  const info = (await listDatasets()).find((d) => d.name === name)
  const list = (await listDatasets()).filter((d) => d.name !== name)
  await saveKv(INDEX, list)
  await saveKv(rowsKey(name), null)
  if ((await getActiveDataset()) === name) await saveKv(ACTIVE, list[0]?.name ?? null)
  const root = await opfsRoot()
  if (!root) return
  if (info?.chunk) await removeChunks(root, name, 0, chunkCount(info.count), info.gen ?? 0)
  await removeSegments(root, name, info?.pre)
  try {
    await root.removeEntry(fileOf(name))
  } catch {
    // already gone
  }
}
