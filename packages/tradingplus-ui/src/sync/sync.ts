import { create } from 'zustand'
import { useStore } from '../state/store'
import { useJournal } from '../workspace/journalStore'
import { onCredentialChange } from '@tradingplus/data-adapters'
import { useNotes } from '../workspace/notesStore'
import { useOrders } from '../trading/ordersStore'
import { useTrading } from '../trading/trading'
import { useLayouts } from '../chart/layoutManager'
import { local, tabShown } from '../data'
import type { Layout } from '../chart/layoutManager'
import { parseTemplate } from './templateTransfer'
import {
  applyEntries,
  available,
  everything,
  loadMeta,
  localEdits,
  saveMetaWhen
} from './syncSections'
import type { Entry, Sec } from './syncModel'
import { sendText, usingRest } from './syncTransport'
import { connectHub } from './syncConnect'
import { handleBulk, setBulkSend } from './syncBulk'
import { SECTION_LABELS, PRIVATE_SECS, cleanFinder, KEY, load, MY_KIND } from './syncConfig'
import type { Peer, TheirLayouts, Choice, Change, SyncState } from './syncConfig'
export { SECTION_LABELS, MY_KIND } from './syncConfig'
export type { Peer, Mode, Choice, Change } from './syncConfig'
export type { Sec } from './syncModel'

// Device sync over the same server (syncHub.ts relays, nothing is stored there).
// 1. both devices open the page from the same server; the hub lists them
// 2. a device asks another to link, the other user accepts (accepting also turns sharing on)
// 3. while both have sharing on, drawing templates, scripts, watchlist and notes follow each other in real time
// Every item has its own version: the newest edit or deletion wins (syncModel.ts, syncSections.ts).

const saved = load()

// Link keys: made by the device that accepts a link and sent back with the accept; both keep it (data layer, local).
// After a server restart or reload the devices show each other the key ('relink'), and only then sync again.
const keys: Record<string, string> = { ...saved.keys }
const verified = new Set<string>()

const newKey = (): string => {
  const a = new Uint8Array(24)
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function')
    crypto.getRandomValues(a)
  else for (let i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256)
  return Array.from(a, (x) => x.toString(16).padStart(2, '0')).join('')
}

// every 'sync' message carries the link key; the receiver drops it when the key is wrong
const keyed = (b: Record<string, unknown>): Record<string, unknown> =>
  b.type === 'sync' && typeof b.to === 'string'
    ? { ...b, data: { ...(b.data as Record<string, unknown>), k: keys[b.to] } }
    : b

export { usingRest }

function post(body: Record<string, unknown>): void {
  const text = JSON.stringify({ from: saved.id, ...keyed(body) })
  sendText(text)
}

setBulkSend((to, msg) => post({ type: 'sync', to, data: { sec: 'bulk', msg } }))

const LOG_KEY = 'syncLog'

function loadLog(): Change[] {
  return local
    .getArray<Change>(LOG_KEY, [])
    .filter((c) => c && typeof c.by === 'string' && c.sec in SECTION_LABELS)
}

function record(c: Change): void {
  const old = useSync.getState().log
  // a drag sends many edits: one row per device and section
  const again = old[0]?.by === c.by && old[0].sec === c.sec && c.at - old[0].at < 10000
  const log = [c, ...(again ? old.slice(1) : old)].slice(0, 30)
  useSync.setState({ log })
  local.setArray(LOG_KEY, log, 200)
}

const choiceOf = (s: SyncState, peer?: string): Choice =>
  (peer ? s.per[peer] : undefined) ?? { mode: s.mode, custom: s.custom }

function choose(next: Choice, peer?: string): void {
  if (peer) useSync.setState({ per: { ...useSync.getState().per, [peer]: next } })
  else useSync.setState(next)
  persist()
  resync(peer)
}

const persist = () => {
  const s = useSync.getState()
  local.setObject(KEY, {
    id: s.me.id,
    name: s.me.name,
    sharing: s.sharing,
    links: s.links,
    keys,
    mode: s.mode,
    custom: s.custom,
    presets: s.presets,
    per: s.per
  })
}

export const useSync = create<SyncState>((set, get) => ({
  me: { id: saved.id, name: saved.name },
  sharing: saved.sharing,
  online: false,
  finder: { addrs: [], codes: [], linked: [], auto: [], lan: false },
  elsewhere: false,
  hub: true,
  peers: [],
  links: saved.links,
  mode: saved.mode,
  custom: saved.custom,
  presets: saved.presets,
  per: saved.per,
  log: loadLog(),
  resetPeer: (peer) => {
    const per = { ...get().per }
    delete per[peer]
    set({ per })
    persist()
    resync(peer)
  },
  pending: [],
  asked: [],
  last: {},
  theirs: {},
  fetchLayouts: (id) => {
    if (!get().theirs[id]) set({ theirs: { ...get().theirs, [id]: 'loading' } })
    post({ type: 'sync', to: id, data: { sec: 'layouts-req' } })
  },
  openLayout: (id, index) => {
    const t = get().theirs[id]
    const l = t && t !== 'loading' ? t.list[index] : undefined
    const peer = get().peers.find((p) => p.id === id)
    if (!l || !t || t === 'loading') return
    useLayouts.getState().addCopy(l, l.name + ' (' + (peer?.name ?? 'other device') + ')', {
      device: id,
      id: t.list[index]?.sid ?? t.ids[index] ?? l.name
    })
  },
  connect: (code, on) => post({ type: 'connect', data: { code, on } }),
  enableLan: () => post({ type: 'lan' }),
  setSharing: (on) => {
    set({ sharing: on })
    persist()
    post({ type: 'state', data: { sharing: on } })
    if (on) for (const id of get().links) snapshot(id)
  },
  setName: (name) => {
    const n = name.slice(0, 40)
    set({ me: { ...get().me, name: n } })
    persist()
    post({ type: 'state', data: { name: n || 'Device' } })
  },
  request: (id) => {
    if (!get().sharing) get().setSharing(true)
    set({ asked: [...new Set([...get().asked, id])] })
    post({ type: 'link-request', to: id })
  },
  accept: (id) => {
    if (!get().sharing) get().setSharing(true)
    keys[id] = newKey()
    verified.add(id)
    set({
      links: [...new Set([...get().links, id])],
      pending: get().pending.filter((p) => p.id !== id)
    })
    persist()
    post({ type: 'link-accept', to: id, data: { k: keys[id] } })
    snapshot(id)
  },
  decline: (id) => {
    set({ pending: get().pending.filter((p) => p.id !== id) })
    post({ type: 'link-decline', to: id })
  },
  setMode: (mode, peer) => choose({ mode, custom: choiceOf(get(), peer).custom }, peer),
  toggleSec: (sec, peer) => {
    const c = choiceOf(get(), peer)
    const cur = c.mode === 'custom' ? c.custom : [...allowedSecs(peer)]
    const custom = cur.includes(sec) ? cur.filter((x) => x !== sec) : [...cur, sec]
    choose({ mode: 'custom', custom }, peer)
  },
  savePreset: (name, peer) => {
    const n = name.trim().slice(0, 40)
    if (!n) return
    const rest = get().presets.filter((p) => p.name !== n)
    set({
      presets: [
        ...rest,
        { id: newKey().slice(0, 8), name: n, secs: [...choiceOf(get(), peer).custom] }
      ]
    })
    persist()
  },
  applyPreset: (id, peer) => {
    const p = get().presets.find((x) => x.id === id)
    if (p) choose({ mode: 'custom', custom: [...p.secs] }, peer)
  },
  deletePreset: (id) => {
    set({ presets: get().presets.filter((p) => p.id !== id) })
    persist()
  },
  unlink: (id) => {
    set({ links: get().links.filter((x) => x !== id), asked: get().asked.filter((x) => x !== id) })
    post({ type: 'link-end', to: id })
    delete keys[id]
    verified.delete(id)
    persist()
  }
}))

// ---- what is synced ----
const KEYS = Object.keys(SECTION_LABELS) as Sec[]

const targets = (): string[] => {
  const s = useSync.getState()
  if (!s.sharing || !s.online) return []
  return s.links.filter((id) => verified.has(id) && s.peers.some((p) => p.id === id && p.sharing))
}

/** The sections this device sends and accepts, from its sync mode. */
export function allowedSecs(peer?: string): Set<Sec> {
  const s = choiceOf(useSync.getState(), peer)
  if (s.mode === 'custom') return new Set(s.custom)
  return new Set(KEYS.filter((k) => s.mode === 'all' || !PRIVATE_SECS.includes(k)))
}

// a mode change exchanges the newly allowed sections with every live device
function resync(peer?: string): void {
  for (const id of targets()) if (!peer || id === peer) snapshot(id)
}

// sections a device still has to get from us, and what arrived while ours could not be read or written
const owed = new Set<string>()
let parked: { sec: Sec; entries: Entry[]; from: string; name: string; cid: string }[] = []

// a large section goes in several messages, each below the hub's size limit
const PART = 2 * 1024 * 1024

function send(sec: Sec, list: Entry[], to: string[], cid: string): void {
  let part: Entry[] = []
  let size = 0
  const flush = () => {
    if (part.length === 0) return
    for (const id of to) post({ type: 'sync', to: id, data: { sec, entries: part, cid } })
    part = []
    size = 0
  }
  for (const e of list) {
    const n = JSON.stringify(e).length
    if (size + n > PART) flush()
    part.push(e)
    size += n
  }
  flush()
}

// local edits are stamped even with nobody connected, so their time is right
function push(sec: Sec): void {
  const me = useSync.getState().me
  const list = localEdits(sec, me.id)
  if (list.length === 0) return
  const to = targets().filter((id) => allowedSecs(id).has(sec))
  if (to.length === 0) return
  const cid = newKey().slice(0, 12)
  send(sec, list, to, cid)
  record({ cid, by: me.id, name: me.name, sec, at: Date.now() })
}

function sendAll(sec: Sec, id: string): void {
  if (!targets().includes(id) || !allowedSecs(id).has(sec)) return
  if (!available(sec)) {
    owed.add(id + ' ' + sec)
    return
  }
  push(sec)
  send(sec, everything(sec, useSync.getState().me.id), [id], newKey().slice(0, 12))
}

function snapshot(id: string): void {
  for (const k of KEYS) sendAll(k, id)
}

// messages are applied one after the other: applying can be asynchronous
let queue: Promise<void> = Promise.resolve()
let applying = false

function take(p: (typeof parked)[number]): void {
  queue = queue.then(async () => {
    if (!available(p.sec)) {
      parked.push(p)
      return
    }
    push(p.sec)
    applying = true
    try {
      if (!(await applyEntries(p.sec, useSync.getState().me.id, p.entries))) return
      record({ cid: p.cid, by: p.from, name: p.name, sec: p.sec, at: Date.now() })
      // pass it on to the other connected devices: what we applied is not seen as a local edit, so push() never sends it
      const onward = targets().filter((x) => x !== p.from && allowedSecs(x).has(p.sec))
      if (onward.length > 0) send(p.sec, p.entries, onward, p.cid)
      useSync.setState({ last: { ...useSync.getState().last, [p.from]: Date.now() } })
    } catch {
      // payload rejected
    } finally {
      applying = false
    }
  })
}

async function receive(m: {
  from: string
  name: string
  type: string
  data: unknown
}): Promise<void> {
  const s = useSync.getState()
  const id = m.from
  if (m.type === 'link-request') {
    if (s.links.includes(id)) return s.accept(id)
    if (!s.pending.some((p) => p.id === id))
      useSync.setState({ pending: [...s.pending, { id, name: m.name }] })
  } else if (m.type === 'link-accept') {
    const k = (m.data as { k?: unknown } | undefined)?.k
    if (!s.asked.includes(id) || typeof k !== 'string' || !k) return
    keys[id] = k
    verified.add(id)
    useSync.setState({
      asked: s.asked.filter((x) => x !== id),
      links: [...new Set([...s.links, id])]
    })
    persist()
    snapshot(id)
  } else if (m.type === 'link-decline') {
    useSync.setState({ asked: s.asked.filter((x) => x !== id) })
  } else if (m.type === 'link-end') {
    useSync.setState({ links: s.links.filter((x) => x !== id) })
    delete keys[id]
    verified.delete(id)
    persist()
  } else if (m.type === 'relink' || m.type === 'relink-ok') {
    const k = (m.data as { k?: unknown } | undefined)?.k
    if (!s.links.includes(id)) {
      // the other device still thinks we are linked: tell it to drop the link
      if (m.type === 'relink') post({ type: 'link-end', to: id })
      return
    }
    if (typeof k !== 'string' || k !== keys[id]) return
    const fresh = !verified.has(id)
    verified.add(id)
    if (m.type === 'relink') post({ type: 'relink-ok', to: id, data: { k } })
    if (fresh) snapshot(id)
  } else if (m.type === 'sync') {
    if (!s.sharing || !s.links.includes(id)) return
    const d = m.data as {
      sec?: Sec | 'layouts-req' | 'layouts-res' | 'bulk'
      msg?: unknown
      entries?: unknown
      payload?: unknown
      cid?: unknown
    }
    if (!verified.has(id) || (d as { k?: unknown }).k !== keys[id]) return
    if (d.sec === 'bulk') return handleBulk(id, d.msg, choiceOf(s, id).mode !== 'custom')
    if (d.sec === 'layouts-req') {
      const all = useLayouts.getState().exportState()
      const current = all.list[all.active]
      // never hand a device its own layouts back as ours (the name check covers copies made before 'origin')
      const fromThem = (l: Layout) =>
        l.origin?.device === id || l.name.endsWith(' (' + m.name + ')')
      // views of any device's layout are never offered as ours: only layouts this device owns
      const list = all.list.filter((l) => !l.origin && !fromThem(l))
      post({
        type: 'sync',
        to: id,
        data: {
          sec: 'layouts-res',
          payload: {
            list,
            ids: list.map((l) => l.sid ?? l.id),
            active: current ? list.indexOf(current) : -1,
            symbol: useStore.getState().chartSymbol,
            yours: current && fromThem(current) ? current.name : '',
            viewing: current?.origin?.device === id ? current.origin.id : ''
          }
        }
      })
      return
    }
    if (d.sec === 'layouts-res') {
      const p = (d.payload ?? {}) as Partial<TheirLayouts>
      let list: Layout[] = []
      try {
        list =
          parseTemplate(
            JSON.stringify({
              app: 'tradingplus',
              kind: 'template',
              layouts: { active: 0, list: p.list }
            })
          ).layouts?.list ?? []
      } catch {
        // payload rejected: shown as nothing to view
      }
      const next: TheirLayouts = {
        list,
        ids: Array.isArray(p.ids) ? p.ids.map(String) : [],
        active: typeof p.active === 'number' ? p.active : -1,
        symbol: typeof p.symbol === 'string' ? p.symbol : '',
        viewing: typeof p.viewing === 'string' ? p.viewing : '',
        yours: typeof p.yours === 'string' ? p.yours : ''
      }
      useSync.setState({ theirs: { ...useSync.getState().theirs, [id]: next } })
      return
    }
    if (!d.sec || !(d.sec in SECTION_LABELS) || !allowedSecs(id).has(d.sec)) return
    if (!Array.isArray(d.entries)) return
    const cid = typeof d.cid === 'string' ? d.cid : newKey().slice(0, 12)
    take({ sec: d.sec, entries: d.entries as Entry[], from: id, name: m.name, cid })
  }
}

function tick(): void {
  if (applying) return
  const waiting = parked
  parked = []
  for (const p of waiting) take(p)
  for (const item of owed) {
    const [id, sec] = item.split(' ') as [string, Sec]
    if (!available(sec)) continue
    owed.delete(item)
    sendAll(sec, id)
  }
  for (const k of KEYS) push(k)
}

let started = false
function startSync(): void {
  if (started || typeof WebSocket === 'undefined') return
  started = true
  saveMetaWhen(() => !useSync.getState().elsewhere)
  void loadMeta(saved.id).then(tick)
  let online = new Set<string>()
  // every device of the last presence list; a linked one that newly shows up gets a 'relink'
  const seen = new Set<string>()
  // fresh connection (first load or the server restarted): nobody is verified until the keys are shown again
  const opened = () => {
    seen.clear()
    verified.clear()
    online = new Set()
    useSync.setState({ online: true, hub: true, elsewhere: false })
  }
  // edits are sent about 200 ms after they happen; the slow timer only catches changes outside the stores
  let timer: ReturnType<typeof setTimeout> | undefined
  const soon = () => {
    if (timer) return
    timer = setTimeout(() => {
      timer = undefined
      tick()
    }, 200)
  }
  useStore.subscribe(soon)
  useNotes.subscribe(soon)
  useOrders.subscribe(soon)
  useTrading.subscribe(soon)
  useJournal.subscribe(soon)
  onCredentialChange(soon)
  useLayouts.subscribe(soon)
  window.setInterval(() => {
    if (tabShown()) tick()
  }, 2000)
  const onPeers = (all: Peer[]) => {
    const peers = all.filter((p) => p.id !== useSync.getState().me.id)
    useSync.setState({ peers })
    const here = new Set(peers.map((p) => p.id))
    for (const id of [...verified]) if (!here.has(id)) verified.delete(id)
    for (const id of [...seen]) if (!here.has(id)) seen.delete(id)
    for (const id of here) {
      if (seen.has(id)) continue
      seen.add(id)
      if (useSync.getState().links.includes(id) && keys[id])
        post({ type: 'relink', to: id, data: { k: keys[id] } })
    }
    const now = new Set(peers.filter((p) => p.sharing).map((p) => p.id))
    // a linked device came back or turned sharing on: exchange everything again
    for (const id of now) if (!online.has(id) && useSync.getState().links.includes(id)) snapshot(id)
    online = now
  }
  const onEvent = (ev: string, data: unknown) => {
    if (ev === 'hub') useSync.setState({ finder: cleanFinder(data) })
    else if (ev === 'peers') onPeers(data as Peer[])
    else if (ev === 'msg') void receive(data as Parameters<typeof receive>[0])
  }
  const query = () => {
    const s = useSync.getState()
    return (
      '?id=' +
      encodeURIComponent(s.me.id) +
      '&name=' +
      encodeURIComponent(s.me.name) +
      '&sharing=' +
      (s.sharing ? '1' : '0') +
      '&kind=' +
      MY_KIND
    )
  }
  connectHub({
    query,
    opened,
    event: onEvent,
    status: (patch) => useSync.setState(patch),
    parked: () => useSync.getState().elsewhere
  })
}

startSync()
// a hot update would leave the old connection running next to a new one
import.meta.hot?.accept(() => window.location.reload())
