// What is synced, as items (syncModel.ts), and the persisted version of each item.
import { useStore } from '../state/store'
import type { Drawing, DrawingTemplate, ScriptDef } from '../state/store'
import { useJournal } from '../workspace/journalStore'
import type { JournalEntry } from '../workspace/journalStore'
import { loadKv, saveKv } from '../data/storage'
import { local } from '../data'
import { getAllCredentials, replaceCredentials } from '@tradingplus/data-adapters'
import { getWatchItems, setWatchItems } from '../workspace/watchlistStore'
import type { WatchItem } from '../workspace/watchlistStore'
import { useNotes } from '../workspace/notesStore'
import type { ChartNote } from '../workspace/notesStore'
import { useOrders } from '../trading/ordersStore'
import type { SyncOrders } from '../trading/ordersStore'
import { exportPaper, importPaper, paperRev, useTrading } from '../trading/trading'
import { useLayouts } from '../chart/layoutManager'
import { loadCanvasSettings } from '../state/persist'
import { applyTemplate, parseTemplate } from './templateTransfer'
import type { TemplateSection } from './templateTransfer'
import { isReady } from '../data/hydration'
import { emptyPaper } from '../trading/paperEngine'
import { entries, hash, merge, track } from './syncModel'
import type { Entry, Items, Meta } from './syncModel'
import type { Sec } from './syncModel'

interface Section {
  ready?: () => boolean
  // cheap change check: identities of the underlying state
  refs: () => unknown[]
  read: () => Items
  valid: (v: unknown) => boolean
  write: (items: Items, changed: string[]) => void | Promise<void>
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const hasId = (v: unknown): boolean => isObj(v) && typeof v.id === 'string'

const byKey = <T>(list: T[], key: (x: T) => string): Items =>
  Object.fromEntries(list.map((x) => [key(x), x]))
const byId = <T extends { id: string }>(list: T[]): Items => byKey(list, (x) => x.id)
const under = <T>(items: Items, prefix: string): [string, T][] =>
  Object.entries(items)
    .filter(([k]) => k.startsWith(prefix))
    .map(([k, v]) => [k.slice(prefix.length), v as T])
const prefixed = (prefix: string, items: Items): Items =>
  Object.fromEntries(Object.entries(items).map(([k, v]) => [prefix + k, v]))

async function viaTemplate(key: TemplateSection, payload: unknown): Promise<void> {
  try {
    const parsed = parseTemplate(
      JSON.stringify({ app: 'tradingplus', kind: 'template', [key]: payload })
    )
    await applyTemplate(parsed, new Set([key]))
  } catch {
    // payload rejected
  }
}

const allDrawings = (): Record<string, Drawing[]> => {
  const s = useStore.getState()
  return s.chartSymbol ? { ...s.drawingsBySymbol, [s.chartSymbol]: s.drawings } : s.drawingsBySymbol
}

const SECTIONS: Record<Sec, Section> = {
  templates: {
    ready: () => isReady('templates'),
    refs: () => {
      const s = useStore.getState()
      return [s.drawingTemplates, s.defaultTemplates]
    },
    read: () => {
      const s = useStore.getState()
      return { ...prefixed('t:', byId(s.drawingTemplates)), ...prefixed('d:', s.defaultTemplates) }
    },
    valid: (v) => typeof v === 'string' || hasId(v),
    write: (items) =>
      useStore.setState({
        drawingTemplates: under<DrawingTemplate>(items, 't:').map(([, v]) => v),
        defaultTemplates: Object.fromEntries(under<string>(items, 'd:'))
      })
  },
  scripts: {
    refs: () => [useStore.getState().scripts],
    read: () => byId(useStore.getState().scripts),
    valid: (v) => hasId(v) && typeof (v as Obj).source === 'string',
    write: (items, changed) => {
      for (const k of changed) {
        const st = useStore.getState()
        const next = items[k] as ScriptDef | undefined
        if (!next) st.removeScript(k)
        else if (st.scripts.some((x) => x.id === k)) st.saveScript(k, next.title, next.source)
        else st.addScripts([{ id: k, title: next.title, source: next.source }])
      }
    }
  },
  watchlist: {
    refs: () => [getWatchItems()],
    read: () => byKey(getWatchItems(), (w) => w.providerId + '|' + w.symbol),
    valid: (v) => isObj(v) && typeof v.providerId === 'string' && typeof v.symbol === 'string',
    write: (items) => setWatchItems(Object.values(items) as WatchItem[])
  },
  notes: {
    ready: () => useNotes.getState().loaded,
    refs: () => [useNotes.getState().notes],
    read: () => byId(useNotes.getState().notes),
    valid: hasId,
    write: (items) => useNotes.getState().setAll(Object.values(items) as ChartNote[])
  },
  journal: {
    ready: () => useJournal.getState().loaded,
    refs: () => [useJournal.getState().entries],
    read: () => byId(useJournal.getState().entries),
    valid: hasId,
    write: (items) => {
      const list = (Object.values(items) as JournalEntry[]).sort((a, b) => b.time - a.time)
      useJournal.setState({ entries: list })
      void saveKv('journal', list)
    }
  },
  alerts: {
    refs: () => [useStore.getState().priceAlerts],
    read: () => byId(useStore.getState().priceAlerts),
    valid: hasId,
    write: (items) => {
      const list = Object.values(items) as ReturnType<typeof useStore.getState>['priceAlerts']
      useStore.setState({ priceAlerts: list })
      local.setArray('priceAlerts', list)
    }
  },
  drawings: {
    ready: () => {
      const l = useLayouts.getState()
      // a view of another device's layout is not ours to share
      return (
        isReady('drawings') &&
        !!useStore.getState().chartSymbol &&
        l.ready &&
        !l.list.find((x) => x.id === l.active)?.origin
      )
    },
    refs: () => {
      const s = useStore.getState()
      return [s.drawings, s.drawingsBySymbol, s.chartSymbol]
    },
    read: () =>
      Object.fromEntries(
        Object.entries(allDrawings()).flatMap(([sym, list]) =>
          list.map((d) => [sym + '\n' + d.id, d] as const)
        )
      ),
    valid: hasId,
    write: (items) => {
      const next: Record<string, Drawing[]> = {}
      for (const [k, v] of Object.entries(items))
        (next[k.slice(0, k.indexOf('\n'))] ??= []).push(v as Drawing)
      const sym = useStore.getState().chartSymbol
      useStore.setState({ drawingsBySymbol: next, drawings: next[sym] ?? [] })
    }
  },
  orders: {
    ready: () => isReady('orders'),
    refs: () => {
      const o = useOrders.getState()
      return [o.all, o.reports, o.selected, o.broker, o.imported]
    },
    read: () => {
      const o = useOrders.getState()
      return {
        ...prefixed('o:', byId(o.all)),
        ...prefixed('r:', o.reports),
        view: { selected: o.selected, broker: o.broker, imported: o.imported }
      }
    },
    valid: isObj,
    write: (items) => {
      const view = items.view as Pick<SyncOrders, 'selected' | 'broker' | 'imported'>
      useOrders.getState().syncIn(
        {
          ...view,
          all: under<SyncOrders['all'][number]>(items, 'o:').map(([, v]) => v),
          reports: Object.fromEntries(under<SyncOrders['reports'][string]>(items, 'r:'))
        },
        false
      )
    }
  },
  // one item per account: its positions, orders and history belong together
  paper: {
    ready: () => useTrading.getState().loaded,
    refs: () => {
      const t = useTrading.getState()
      return [t.paper, t.accounts, paperRev()]
    },
    read: () => {
      const p = exportPaper()
      return Object.fromEntries(p.accounts.map((a) => [a.id, { a, s: p.states[a.id] }]))
    },
    valid: (v) => isObj(v) && hasId(v.a),
    write: (items) => {
      type P = Parameters<typeof importPaper>[0]
      const list = Object.values(items) as {
        a: NonNullable<P['accounts']>[number]
        s: NonNullable<P['states']>[string]
      }[]
      importPaper(
        {
          accounts: list.map((x) => x.a),
          states: Object.fromEntries(list.map((x) => [x.a.id, x.s]))
        },
        false
      )
    }
  },
  credentials: {
    refs: () => [getAllCredentials()],
    read: () => ({ ...getAllCredentials() }),
    valid: (v) => typeof v === 'string' && !!v,
    write: (items) => replaceCredentials(items as Record<string, string>)
  },
  appearance: {
    refs: () => {
      const s = useStore.getState()
      return [s.theme, s.accentStyle, s.editorStyle, s.fontId, s.editorFontId, s.canvasSettings]
    },
    read: () => {
      const s = useStore.getState()
      const other = s.theme === 'dark' ? 'light' : 'dark'
      return {
        all: {
          theme: s.theme,
          accent: s.accentStyle,
          editor: s.editorStyle,
          font: s.fontId,
          editorFont: s.editorFontId,
          canvas: { [s.theme]: s.canvasSettings, [other]: loadCanvasSettings(other) }
        }
      }
    },
    valid: isObj,
    write: (items) => viaTemplate('appearance', items.all)
  },
  toolbar: {
    refs: () => {
      const s = useStore.getState()
      return [
        s.favTools,
        s.favIntervals,
        s.favBarHidden,
        s.keepLeftEdge,
        s.magnet,
        s.lockAll,
        s.hideAll
      ]
    },
    read: () => {
      const s = useStore.getState()
      return {
        all: {
          favTools: s.favTools,
          favIntervals: s.favIntervals,
          favBarHidden: s.favBarHidden,
          keepLeftEdge: s.keepLeftEdge,
          magnet: s.magnet,
          lockAll: s.lockAll,
          hideAll: s.hideAll
        }
      }
    },
    valid: isObj,
    write: (items) => viaTemplate('toolbar', items.all)
  }
}

// per device id: a device that got a new identity must not read its missing data as deletions
let metaKey = 'syncMeta'
let metas: Record<string, Meta> | null = null
const seen: Partial<Record<Sec, { slot: string; refs: unknown[] }>> = {}

export const loadMeta = async (me: string): Promise<void> => {
  metaKey = 'syncMeta:' + me
  metas = await loadKv<Record<string, Meta>>(metaKey, {})
}

let timer: ReturnType<typeof setTimeout> | undefined
let canSave: () => boolean = () => true
/** A tab that lost the connection to another tab must not overwrite that tab's versions. */
export const saveMetaWhen = (fn: () => boolean): void => {
  canSave = fn
}
const save = (): void => {
  clearTimeout(timer)
  timer = setTimeout(() => {
    if (canSave()) void saveKv(metaKey, metas)
  }, 300)
}

const meta = (): Record<string, Meta> => {
  if (!metas) throw new Error('sync versions not loaded')
  return metas
}

export const available = (sec: Sec): boolean => !!metas && (SECTIONS[sec].ready?.() ?? true)

// drawings belong to a layout, so each own layout has its own versions
const slotOf = (sec: Sec): string =>
  sec === 'drawings' ? sec + '@' + useLayouts.getState().active : sec

function stamp(sec: Sec, me: string): { items: Items; changed: string[] } {
  const slot = slotOf(sec)
  const items = SECTIONS[sec].read()
  const next = track(meta()[slot], items, me, Date.now())
  const isNew = !meta()[slot]
  meta()[slot] = next.meta
  if (isNew || next.changed.length > 0) save()
  return { items, changed: isNew ? [] : next.changed }
}

/** Local edits since the last call. Switching layouts is not an edit of the drawings. */
export function localEdits(sec: Sec, me: string): Entry[] {
  if (!available(sec)) return []
  const slot = slotOf(sec)
  const refs = SECTIONS[sec].refs()
  const old = seen[sec]
  const switched = !!old && old.slot !== slot
  if (old && !switched && refs.every((x, i) => x === old.refs[i])) return []
  seen[sec] = { slot, refs }
  const { items, changed } = stamp(sec, me)
  return switched ? [] : entries(meta()[slot], items, changed)
}

/** Every version of a section; call only when it is available and localEdits() has been sent. */
export function everything(sec: Sec, me: string): Entry[] {
  const { items } = stamp(sec, me)
  return entries(meta()[slotOf(sec)], items)
}

/** Applies the newer incoming versions; true when something here changed. */
export async function applyEntries(sec: Sec, me: string, incoming: Entry[]): Promise<boolean> {
  const { items } = stamp(sec, me)
  const slot = slotOf(sec)
  // first link: both devices have a 'main' paper account; one with trades is not overwritten by an untracked one
  const traded = (k: string): boolean => {
    const mine = items[k] as { s?: unknown } | undefined
    return !!mine && hash(mine.s) !== hash(emptyPaper())
  }
  const good = incoming.filter(
    (e) =>
      e &&
      (e.del || SECTIONS[sec].valid(e.v)) &&
      !(sec === 'paper' && e.t === 0 && meta()[slot][e.k]?.t === 0 && traded(e.k))
  )
  const next = merge(meta()[slot], items, good)
  meta()[slot] = next.meta
  save()
  if (next.changed.length === 0) return false
  await SECTIONS[sec].write(next.items, next.changed)
  // a store may normalise what it was given: that is not a local edit, or the devices would echo it forever
  const stored = SECTIONS[sec].read()
  for (const k of next.changed)
    if (k in stored) next.meta[k] = { ...next.meta[k], h: hash(stored[k]) }
  seen[sec] = { slot, refs: SECTIONS[sec].refs() }
  return true
}
