import { create } from 'zustand'
import { loadKv, saveKv } from '../data/storage'

/** A reference captured with a note: OHLC of the bar, an indicator value or an order on that bar. */
export interface NoteRef {
  kind: 'ohlc' | 'indicator' | 'order'
  label: string
  value: string
}

/** A chart note pinned to a symbol, a bar time and a price. During replay it appears when the cursor reaches `at`. */
export interface ChartNote {
  id: string
  sym: string
  // interval label, e.g. '5m'
  tf: string
  // wall-clock time of the bar it sits on (bar.rt ?? bar.time), projected with chartTime
  time: number
  // replay cursor time when it was written (1m resolution); absent outside replay
  at?: number
  price: number
  text: string
  tags: string[]
  refs: NoteRef[]
  created: number
  updated: number
}

type NewNote = Omit<ChartNote, 'id' | 'created' | 'updated'>

const KEY = 'chartNotes'

interface NotesState {
  notes: ChartNote[]
  loaded: boolean
  add: (n: NewNote) => string
  update: (id: string, patch: Partial<Omit<ChartNote, 'id' | 'created'>>) => void
  remove: (id: string) => void
  setAll: (notes: ChartNote[]) => void
}

const newId = (): string => 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5)

let timer: ReturnType<typeof setTimeout> | undefined

export const useNotes = create<NotesState>((set, get) => {
  const commit = (notes: ChartNote[]) => {
    set({ notes })
    // before the stored notes are read, a write would overwrite them
    if (!get().loaded) return
    clearTimeout(timer)
    timer = setTimeout(() => void saveKv(KEY, get().notes), 300)
  }
  return {
    notes: [],
    loaded: false,
    add: (n) => {
      const id = newId()
      const now = Date.now()
      commit([...get().notes, { ...n, id, created: now, updated: now }])
      return id
    },
    update: (id, patch) =>
      commit(get().notes.map((x) => (x.id === id ? { ...x, ...patch, updated: Date.now() } : x))),
    remove: (id) => commit(get().notes.filter((x) => x.id !== id)),
    setAll: (notes) => commit(notes)
  }
})

void loadKv<ChartNote[]>(KEY, []).then((saved) => {
  const mine = useNotes.getState().notes
  const ids = new Set(mine.map((x) => x.id))
  const old = (Array.isArray(saved) ? saved : []).filter((x) => x && !ids.has(x.id))
  useNotes.setState({ notes: [...old, ...mine], loaded: true })
})

window.addEventListener('pagehide', () => {
  const s = useNotes.getState()
  if (s.loaded) void saveKv(KEY, s.notes)
})
