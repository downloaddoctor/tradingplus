import { create } from 'zustand'
import { loadKv, saveKv } from '../data/storage'
import { LAB } from '../data/lab'
import { saveScriptInds } from '../state/persist'
import { DEFAULT_SCRIPTS, DEMO_SCRIPT } from './indicatorScripts'
import { INDICATOR_COLORS, INDICATOR_PARAM_DEFAULTS, useStore } from '../state/store'
import type { Drawing, IndicatorConfig, ScriptIndicator } from '../state/store'

// Layout manager: a layout holds the drawings of every symbol plus the chart indicators (built-in and script).
// The active layout is the live store state (already persisted by the existing mechanisms); inactive layouts are
// stored as snapshots in IndexedDB key 'layouts'. A new layout starts empty: no drawings, no indicators.
// Demo layout: a first-time user with no market data (proxy not connected) gets a temporary 'Demo' layout with every
// stock indicator except Bollinger Bands; once real provider data is shown it is deleted for good.

export interface Layout {
  id: string
  // sync id: made once, kept in templates and sent to other devices, so a copy finds its owner again after reconnecting
  sid?: string
  name: string
  demo?: boolean
  // test lab layout (?demo=true); `back` = the layout to return to without the lab
  lab?: boolean
  back?: string
  // a view of another device's layout: local only, its drawings are never synced
  origin?: { device: string; id: string }
  drawings: Record<string, Drawing[]>
  indicators: IndicatorConfig[]
  scriptIndicators: ScriptIndicator[]
}

type Snapshot = Omit<Layout, 'id' | 'sid' | 'name' | 'demo' | 'lab' | 'back' | 'origin'>

const KEY = 'layouts'
const DEMO_SCRIPTS = ['sma', 'ema', 'rsi', 'macd'] as const

function capture(): Snapshot {
  const s = useStore.getState()
  return {
    drawings: s.chartSymbol
      ? { ...s.drawingsBySymbol, [s.chartSymbol]: s.drawings }
      : s.drawingsBySymbol,
    indicators: s.indicators,
    scriptIndicators: s.scriptIndicators
  }
}

function apply(l: Snapshot): void {
  const s = useStore.getState()
  saveScriptInds(l.scriptIndicators)
  useStore.setState({
    drawingsBySymbol: l.drawings,
    drawings: s.chartSymbol ? (l.drawings[s.chartSymbol] ?? []) : [],
    indicators: l.indicators,
    scriptIndicators: l.scriptIndicators,
    scriptIndResults: {},
    scriptIndStatus: {},
    linkedScriptInd: null,
    sindSettingsId: null,
    indicatorSettingsId: null,
    drawingSettingsId: null,
    past: [],
    future: [],
    selectedId: null,
    selectedIds: []
  })
}

const newId = () => 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)

const emptyLayout = (name: string): Layout => ({
  id: newId(),
  sid: newId(),
  name,
  drawings: {},
  indicators: [],
  scriptIndicators: []
})

// real data may show before init finishes (IndexedDB read): leaveDemo then runs at the end of init
let realSeen = false
let initing = false

interface LayoutsState {
  ready: boolean
  active: string
  list: Layout[]
  /** `demo` = the app started on demo candles (no provider data yet). */
  init: (demo?: boolean) => Promise<void>
  /** Real data is on screen: delete the demo layout and go back to the user's own. */
  leaveDemo: () => void
  create: (name: string) => void
  switchTo: (id: string) => void
  rename: (id: string, name: string) => void
  remove: (id: string) => void
  /** Every user layout (the active one refreshed) for template export; `active` is an index into `list`. */
  exportState: () => { active: number; list: Layout[] }
  /** Replaces all layouts (template import); the one at index `active` becomes the live state. */
  importState: (list: Layout[], active: number) => void
  /** Opens another device's layout as a view; viewing the same one again refreshes it instead of adding a copy. */
  addCopy: (layout: Layout, name: string, origin: { device: string; id: string }) => void
}

export const useLayouts = create<LayoutsState>((set, get) => {
  const persist = () => void saveKv(KEY, { active: get().active, list: get().list })
  // keep the active layout's stored snapshot current before leaving it
  const refreshActive = (): Layout[] =>
    get().list.map((l) => (l.id === get().active ? { ...l, ...capture() } : l))
  return {
    ready: false,
    active: '',
    list: [],
    init: async (demo = false) => {
      if (get().ready || initing) return
      initing = true
      const saved = await loadKv<{ active: string; list: Layout[] } | null>(KEY, null)
      if (saved && Array.isArray(saved.list) && saved.list.length > 0) {
        const active = saved.list.some((l) => l.id === saved.active)
          ? saved.active
          : saved.list[0].id
        set({
          ready: true,
          active,
          list: saved.list.map((l) => (l.sid || l.origin ? l : { ...l, sid: newId() }))
        })
      } else {
        // first run: the user's own state becomes 'Layout 1' (drawings read from storage: the store may not have them yet)
        const drawings = await loadKv<Record<string, Drawing[]>>('drawingsBySymbol', {})
        const first: Layout = {
          id: newId(),
          sid: newId(),
          name: 'Layout 1',
          ...capture(),
          drawings
        }
        set({ ready: true, active: first.id, list: [first] })
        if (demo && !realSeen && !LAB) {
          const d: Layout = { ...emptyLayout('Demo'), demo: true }
          set({ active: d.id, list: [first, d] })
          apply(d)
          const st = useStore.getState()
          for (const k of DEMO_SCRIPTS) {
            const s = DEFAULT_SCRIPTS[k]
            if (s) st.addScriptIndicator(s.title, s.source, {})
          }
          // the demo script (plots + crossover markers) goes on the chart and opens in the editor
          const sid = st.addScriptIndicator(DEMO_SCRIPT.title, DEMO_SCRIPT.source, {})
          const cur = useStore.getState()
          cur.setScript(DEMO_SCRIPT.source)
          cur.setLinkedScriptInd(sid)
          const defId = cur.scriptIndicators.find((i) => i.id === sid)?.scriptId
          if (defId) cur.setLinkedScriptDef(defId)
          window.dispatchEvent(new Event('tradingplus:open-console'))
          useStore.setState({
            indicators: [
              {
                id: 'i' + Date.now().toString(36) + 'demo',
                type: 'volume',
                color: INDICATOR_COLORS.volume,
                params: { ...INDICATOR_PARAM_DEFAULTS.volume }
              }
            ]
          })
          set({ list: refreshActive() })
        }
      }
      // the test lab works in its own empty layout, so the user's indicators are neither shown nor changed
      const { list, active } = get()
      const testing = list.find((l) => l.lab)
      if (LAB && active !== testing?.id) {
        // read from storage: the store may not have the drawings yet. The lab keeps them too (its symbols differ),
        // so the persisted copy never loses them
        const drawings = await loadKv<Record<string, Drawing[]>>('drawingsBySymbol', {})
        const mine = list
          .filter((l) => !l.lab)
          .map((l) => (l.id === active ? { ...l, ...capture(), drawings } : l))
        const d: Layout = { ...emptyLayout('Test lab'), lab: true, back: active, drawings }
        set({ list: [...mine, d], active: d.id })
        apply(d)
      } else if (!LAB && testing) {
        const rest = list.filter((l) => !l.lab)
        if (rest.length === 0) rest.push(emptyLayout('Layout 1'))
        if (active === testing.id) {
          const target = rest.find((l) => l.id === testing.back) ?? rest[0]
          set({ list: rest, active: target.id })
          apply(target)
        } else set({ list: rest })
      }
      initing = false
      persist()
      // a demo layout left from a previous visit has no place once real data shows
      if (!demo || realSeen) get().leaveDemo()
    },
    leaveDemo: () => {
      realSeen = true
      const { ready, list, active } = get()
      const demo = list.find((l) => l.demo)
      if (!ready || !demo) return
      let rest = list.filter((l) => !l.demo)
      if (rest.length === 0) rest = [emptyLayout('Layout 1')]
      if (active !== demo.id) {
        set({ list: rest })
      } else {
        set({ list: rest, active: rest[0].id })
        apply(rest[0])
      }
      persist()
    },
    exportState: () => {
      const list = get().ready ? refreshActive() : [{ ...emptyLayout('Layout 1'), ...capture() }]
      const mine = list.filter((l) => !l.demo && !l.lab)
      const i = mine.findIndex((l) => l.id === get().active)
      return { active: Math.max(i, 0), list: mine }
    },
    importState: (list, active) => {
      if (!get().ready || list.length === 0) return
      const next = list.map((l) => ({ ...l, id: newId(), sid: l.sid || newId() }))
      const target = next[Math.min(Math.max(active, 0), next.length - 1)]
      set({ list: next, active: target.id })
      apply(target)
      persist()
    },
    addCopy: (layout, name, origin) => {
      if (!get().ready) return
      const list = refreshActive()
      const old = list.find((l) => l.origin?.device === origin.device && l.origin.id === origin.id)
      const copy: Layout = {
        ...structuredClone(layout),
        id: old?.id ?? newId(),
        sid: old?.sid ?? newId(),
        name,
        origin,
        demo: undefined,
        lab: undefined,
        back: undefined
      }
      set({
        list: old ? list.map((l) => (l.id === old.id ? copy : l)) : [...list, copy],
        active: copy.id
      })
      apply(copy)
      persist()
    },
    create: (name) => {
      if (!get().ready) return
      const list = refreshActive()
      const layout = emptyLayout(name.trim() || 'Layout ' + (list.length + 1))
      set({ list: [...list, layout], active: layout.id })
      apply(layout)
      persist()
    },
    switchTo: (id) => {
      const { active, ready } = get()
      if (!ready || id === active) return
      const list = refreshActive()
      const target = list.find((l) => l.id === id)
      if (!target) return
      set({ list, active: id })
      apply(target)
      persist()
    },
    rename: (id, name) => {
      const n = name.trim()
      if (!n) return
      set({ list: get().list.map((l) => (l.id === id ? { ...l, name: n } : l)) })
      persist()
    },
    remove: (id) => {
      const { list, active } = get()
      if (list.length <= 1) return
      const rest = refreshActive().filter((l) => l.id !== id)
      if (id !== active) {
        set({ list: rest })
      } else {
        set({ list: rest, active: rest[0].id })
        apply(rest[0])
      }
      persist()
    }
  }
})
