import { kv, local } from '../data'
import { useStore } from '../state/store'
import {
  loadFavBarHidden,
  loadFavIntervals,
  loadFavs,
  loadIndicators,
  loadKeepLeftEdge,
  loadLibrary,
  loadTheme
} from '../state/persist'
import { useNotes } from '../workspace/notesStore'
import type { ChartNote } from '../workspace/notesStore'
import type { PriceAlert } from '../state/store'

// Live state: a change written by another tab reaches this tab's stores without a reload.
// Only remote changes are applied; own writes already updated the store.
export function installLiveSync(): void {
  const on = (key: string, apply: () => void) =>
    local.subscribe(key, (origin) => {
      if (origin === 'remote') apply()
    })
  const set = useStore.setState

  on('favTools', () => set({ favTools: loadFavs() }))
  on('favIntervals', () => set({ favIntervals: loadFavIntervals() }))
  on('favBarHidden', () => set({ favBarHidden: loadFavBarHidden() }))
  on('keepLeftEdge', () => set({ keepLeftEdge: loadKeepLeftEdge() }))
  on('indicators', () => set({ indicators: loadIndicators() }))
  const lib = () => {
    const { scripts, inds } = loadLibrary()
    set({ scripts, scriptIndicators: inds })
  }
  on('scriptLib', lib)
  on('scriptIndicators', lib)
  on('theme', () => {
    const t = loadTheme()
    if (t !== useStore.getState().theme) useStore.getState().setTheme(t)
  })
  on('priceAlerts', () =>
    set({ priceAlerts: local.get<PriceAlert[]>('priceAlerts', [], Array.isArray) })
  )

  kv.subscribe('chartNotes', (origin) => {
    if (origin !== 'remote' || !useNotes.getState().loaded) return
    void kv.load<ChartNote[]>('chartNotes', []).then((notes) => {
      if (Array.isArray(notes)) useNotes.setState({ notes })
    })
  })
}
