import { create } from 'zustand'
import { loadKv, saveKv } from '../data/storage'

/** Trade journal (what happened and why) and strategy journal (ideas, tests, results), with chart screenshots. */
export type JournalKind = 'trade' | 'strategy'
export type Outcome = '' | 'win' | 'loss' | 'be'

interface Shot {
  // data URL
  url: string
  caption: string
}

export interface JournalEntry {
  id: string
  kind: JournalKind
  title: string
  // markdown-like text: # headings, - bullets, - [ ] checklists, **bold**
  text: string
  shots: Shot[]
  symbol: string
  tf: string
  tags: string[]
  pinned: boolean
  // 0 = not rated
  rating: number
  // '' = decided from the R result when there is one
  outcome: Outcome
  // trade: side, entry, stop, target, exit; strategy: status
  fields: Record<string, string>
  // created / last edited, ms
  time: number
  updated: number
}

export type NewEntry = Omit<JournalEntry, 'id' | 'time' | 'updated'>

const KEY = 'journal'
const SHOT_W = 1280

export const STATUSES = ['Idea', 'Testing', 'Validated', 'Live', 'Dropped']

const TEMPLATES: Record<JournalKind, string> = {
  trade:
    '## Setup\n\n## Why I took it\n\n## Management\n\n## Result\n\n## Lesson\n- [ ] Followed my plan\n- [ ] Risk within my limit\n',
  strategy:
    '## Hypothesis\n\n## Rules\n- Entry: \n- Exit: \n- Filter: \n\n## Parameters tested\n\n## Results\n\n## Next steps\n- [ ] \n'
}

export const blank = (kind: JournalKind, symbol: string, tf: string): NewEntry => ({
  kind,
  title: '',
  text: TEMPLATES[kind],
  shots: [],
  symbol,
  tf,
  tags: [],
  pinned: false,
  rating: 0,
  outcome: '',
  fields: kind === 'trade' ? { side: 'long' } : { status: STATUSES[0] }
})

const num = (s: string | undefined): number | null => {
  const n = Number(s)
  return s !== undefined && s.trim() !== '' && Number.isFinite(n) ? n : null
}

/** Planned reward to risk and the result in R (multiples of the risk), from the trade fields. */
export function metricsOf(f: Record<string, string>): { rr: number | null; r: number | null } {
  const entry = num(f.entry)
  const stop = num(f.stop)
  if (entry === null || stop === null || entry === stop) return { rr: null, r: null }
  const risk = Math.abs(entry - stop)
  const dir = f.side === 'short' ? -1 : 1
  const target = num(f.target)
  const exit = num(f.exit)
  return {
    rr: target === null ? null : Math.abs(target - entry) / risk,
    r: exit === null ? null : ((exit - entry) * dir) / risk
  }
}

export function effectiveOutcome(e: JournalEntry): Outcome {
  if (e.outcome) return e.outcome
  const { r } = metricsOf(e.fields)
  return r === null ? '' : r > 0 ? 'win' : r < 0 ? 'loss' : 'be'
}

// entries saved by older versions had plain screenshot strings and no tags
function normalize(x: Partial<JournalEntry> & { shots?: unknown[] }): JournalEntry {
  const kind: JournalKind = x.kind === 'strategy' ? 'strategy' : 'trade'
  return {
    id: x.id ?? newId(),
    kind,
    title: x.title ?? '',
    text: x.text ?? '',
    shots: (x.shots ?? []).map((s) =>
      typeof s === 'string' ? { url: s, caption: '' } : (s as Shot)
    ),
    symbol: x.symbol ?? '',
    tf: x.tf ?? '',
    tags: Array.isArray(x.tags) ? x.tags : [],
    pinned: !!x.pinned,
    rating: x.rating ?? 0,
    outcome: x.outcome ?? '',
    fields: x.fields ?? {},
    time: x.time ?? Date.now(),
    updated: x.updated ?? x.time ?? Date.now()
  }
}

interface JournalState {
  entries: JournalEntry[]
  loaded: boolean
  add: (e: NewEntry) => string
  update: (id: string, patch: Partial<Omit<JournalEntry, 'id' | 'time'>>) => void
  remove: (id: string) => void
}

const newId = (): string => Date.now().toString(36) + Math.random().toString(36).slice(2, 6)

let timer: ReturnType<typeof setTimeout> | undefined

export const useJournal = create<JournalState>((set, get) => {
  const commit = (entries: JournalEntry[]) => {
    set({ entries })
    // before the stored entries are read, a write would overwrite them
    if (!get().loaded) return
    clearTimeout(timer)
    timer = setTimeout(() => void saveKv(KEY, get().entries), 400)
  }
  return {
    entries: [],
    loaded: false,
    add: (e) => {
      const id = newId()
      const now = Date.now()
      commit([{ ...e, id, time: now, updated: now }, ...get().entries])
      return id
    },
    update: (id, patch) =>
      commit(get().entries.map((x) => (x.id === id ? { ...x, ...patch, updated: Date.now() } : x))),
    remove: (id) => commit(get().entries.filter((x) => x.id !== id))
  }
})

void loadKv<unknown[]>(KEY, []).then((saved) => {
  const mine = useJournal.getState().entries
  const ids = new Set(mine.map((x) => x.id))
  const old = (Array.isArray(saved) ? saved : [])
    .map((x) => normalize(x as Partial<JournalEntry>))
    .filter((x) => !ids.has(x.id))
  useJournal.setState({
    entries: [...mine, ...old].sort((a, b) => b.time - a.time),
    loaded: true
  })
})

// the last edit may still wait for its delayed write
window.addEventListener('pagehide', () => {
  const s = useJournal.getState()
  if (s.loaded) void saveKv(KEY, s.entries)
})

/** Shrinks any image data URL to a JPEG of at most 1280 px wide. */
export async function shrinkImage(url: string): Promise<string> {
  const img = new Image()
  await new Promise<void>((ok, bad) => {
    img.onload = () => ok()
    img.onerror = () => bad(new Error('Image could not be read'))
    img.src = url
  })
  const w = Math.min(SHOT_W, img.width)
  const h = Math.round((img.height * w) / img.width)
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  c.getContext('2d')!.drawImage(img, 0, 0, w, h)
  return c.toDataURL('image/jpeg', 0.85)
}

/** The chart as it looks now (candles, indicators, drawings, trade lines), shrunk to a JPEG data URL. */
export function captureChart(): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Capture timed out')), 4000)
    window.dispatchEvent(
      new CustomEvent('tradingplus:capture', {
        detail: {
          done: (url: string) => {
            clearTimeout(t)
            resolve(url)
          }
        }
      })
    )
  }).then(shrinkImage)
}
