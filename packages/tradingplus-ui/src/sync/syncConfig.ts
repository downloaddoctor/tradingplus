import { local, session } from '../data'
import type { Layout } from '../chart/layoutManager'
import type { Sec } from './syncModel'

// Device sync types, section labels and the saved identity/choices (read once at startup by sync.ts).

export type DeviceKind = 'phone' | 'tablet' | 'computer'

// what this device is, from the browser; the name is the user's to change and says nothing about it
function deviceKind(): DeviceKind {
  const ua = navigator.userAgent
  // iPadOS asks for desktop pages as a Mac, so touch points tell it apart
  const ipad = /iPad/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)
  if (ipad || /Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobi/i.test(ua))) return 'tablet'
  return /Mobi|iPhone|Android/i.test(ua) ? 'phone' : 'computer'
}
export const MY_KIND = deviceKind()

export interface Peer {
  id: string
  name: string
  kind: DeviceKind
  sharing: boolean
}

export interface TheirLayouts {
  list: Layout[]
  // their layout ids, aligned with list
  ids: string[]
  // index of the layout they have open, -1 when it is a view of ours
  active: number
  symbol: string
  // name of their view of one of our layouts, '' when they are on their own
  yours: string
  // sync id of our layout they have open ('' when none)
  viewing: string
}

export const SECTION_LABELS: Record<Sec, string> = {
  appearance: 'Appearance (theme, colours, fonts)',
  toolbar: 'Toolbar favourites and flags',
  templates: 'Drawing templates',
  scripts: 'Scripts',
  watchlist: 'Watchlist',
  notes: 'Chart notes',
  orders: 'Imported orders and reports',
  paper: 'Paper accounts, positions and orders',
  credentials: 'Broker and API access tokens',
  drawings: 'Drawings on every symbol',
  journal: 'Journal',
  alerts: 'Price alerts'
}

export type Mode = 'all' | 'public' | 'custom'
interface Preset {
  id: string
  name: string
  secs: Sec[]
}
export interface Choice {
  mode: Mode
  custom: Sec[]
}
// one synced edit: its own id and the id of the device that made it
export interface Change {
  cid: string
  by: string
  name: string
  sec: Sec
  at: number
}
// 'public' mode shares everything except these
export const PRIVATE_SECS: Sec[] = ['credentials']
const cleanSecs = (x: unknown): Sec[] =>
  Array.isArray(x) ? x.filter((k): k is Sec => typeof k === 'string' && k in SECTION_LABELS) : []

export const KEY = 'sync'

interface Saved {
  id: string
  name: string
  sharing: boolean
  links: string[]
  keys: Record<string, string>
  mode: Mode
  custom: Sec[]
  presets: Preset[]
  per: Record<string, Choice>
}

const cleanPer = (x: unknown): Record<string, Choice> => {
  const out: Record<string, Choice> = {}
  if (!x || typeof x !== 'object') return out
  for (const [id, c] of Object.entries(x as Record<string, Partial<Choice> | null>)) {
    // an unreadable choice shares no secrets
    const mode = c?.mode === 'all' || c?.mode === 'custom' ? c.mode : 'public'
    out[id] = { mode, custom: cleanSecs(c?.custom) }
  }
  return out
}

export function load(): Saved {
  try {
    const v = (local.getObject<Partial<Saved>, null>(KEY, null) ??
      JSON.parse(session.get(KEY) ?? 'null')) as Partial<Saved> | null
    if (v && typeof v.id === 'string' && typeof v.name === 'string') {
      const keys: Record<string, string> = {}
      if (v.keys && typeof v.keys === 'object')
        for (const [a, b] of Object.entries(v.keys)) if (typeof b === 'string' && b) keys[a] = b
      return {
        id: v.id,
        name: v.name,
        sharing: v.sharing === true,
        // a link without a key (made before keys existed) cannot be verified again, so it is dropped
        links: Array.isArray(v.links)
          ? v.links.filter((x): x is string => typeof x === 'string' && !!keys[x])
          : [],
        keys,
        mode: v.mode === 'public' || v.mode === 'custom' ? v.mode : 'all',
        custom: cleanSecs(v.custom),
        per: cleanPer(v.per),
        presets: Array.isArray(v.presets)
          ? v.presets
              .filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string')
              .map((p) => ({ id: p.id, name: p.name.slice(0, 40), secs: cleanSecs(p.secs) }))
          : []
      }
    }
  } catch {
    // storage blocked or corrupt: a new identity is made
  }
  // crypto.randomUUID is missing on plain http (LAN address), so the id is made by hand
  const rand = Array.from({ length: 15 }, () => Math.floor(Math.random() * 36).toString(36)).join(
    ''
  )
  // the first letter tells the kind of device in logs
  const [letter, label] = {
    computer: ['c', 'Computer '],
    tablet: ['t', 'Tablet '],
    phone: ['p', 'Phone ']
  }[MY_KIND]
  const id = letter + rand
  return {
    id,
    name: label + rand.slice(0, 3),
    sharing: false,
    links: [],
    keys: {},
    mode: 'all',
    custom: [],
    presets: [],
    per: {}
  }
}

export interface SyncState {
  me: { id: string; name: string }
  sharing: boolean
  online: boolean
  // another tab of this browser holds the connection
  elsewhere: boolean
  // false when the server has no hub (static host)
  hub: boolean
  peers: Peer[]
  links: string[]
  // what this device sends and accepts: everything, everything but credentials, or a chosen set.
  // mode/custom are the default; per holds the own choice of single devices
  per: Record<string, Choice>
  log: Change[]
  resetPeer: (peer: string) => void
  mode: Mode
  custom: Sec[]
  presets: Preset[]
  pending: { id: string; name: string }[]
  asked: string[]
  last: Record<string, number>
  // layouts of other devices, fetched on demand and never synced
  theirs: Record<string, TheirLayouts | 'loading'>
  fetchLayouts: (id: string) => void
  openLayout: (id: string, index: number) => void
  // this server's own addresses on the local network
  finder: Finder
  connect: (code: string, on: boolean) => void
  enableLan: () => void
  setSharing: (on: boolean) => void
  setName: (name: string) => void
  request: (id: string) => void
  accept: (id: string) => void
  decline: (id: string) => void
  unlink: (id: string) => void
  setMode: (mode: Mode, peer?: string) => void
  toggleSec: (sec: Sec, peer?: string) => void
  savePreset: (name: string, peer?: string) => void
  applyPreset: (id: string, peer?: string) => void
  deletePreset: (id: string) => void
}

export interface Finder {
  // this server's 6-character codes (its LAN ips), and the codes of servers linked by code
  addrs: string[]
  codes: string[]
  linked: string[]
  // codes of servers found by the automatic search
  auto: string[]
  // the server is local-only and can be opened to the network
  lan: boolean
}
const strings = (x: unknown): string[] =>
  Array.isArray(x) ? x.filter((a): a is string => typeof a === 'string') : []
export const cleanFinder = (x: unknown): Finder => {
  const f = (x ?? {}) as Partial<Finder>
  return {
    addrs: strings(f.addrs),
    codes: strings(f.codes),
    linked: strings(f.linked),
    auto: strings(f.auto),
    lan: f.lan === true
  }
}
