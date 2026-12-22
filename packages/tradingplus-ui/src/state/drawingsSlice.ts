import type { StoreApi } from 'zustand'
import type { AppState } from './store'
import type { DrawingTemplate } from './types'
import { loadLastStyles, newDrawingLook, rememberStyle } from './persist'

// Drawings, selection, undo/redo and drawing templates of the app store (state slice, spread into useStore).
type DrawingsKeys =
  | 'drawings'
  | 'drawingsBySymbol'
  | 'past'
  | 'future'
  | 'selectedId'
  | 'selectedIds'
  | 'selectDrawing'
  | 'selectAllDrawings'
  | 'removeUnlockedDrawings'
  | 'removeDrawings'
  | 'toggleLockedMany'
  | 'commitDrawing'
  | 'drawingSettingsId'
  | 'setDrawingSettingsId'
  | 'drawingTemplates'
  | 'lastStyles'
  | 'defaultTemplates'
  | 'saveTemplate'
  | 'deleteTemplate'
  | 'setDefaultTemplate'
  | 'reorderTemplate'
  | 'addDrawing'
  | 'updateDrawing'
  | 'removeDrawing'
  | 'toggleVisible'
  | 'toggleLocked'
  | 'updateStyle'
  | 'undo'
  | 'redo'
  | 'clearAll'

export function drawingsSlice(set: StoreApi<AppState>['setState']): Pick<AppState, DrawingsKeys> {
  return {
    drawings: [],
    drawingsBySymbol: {},
    past: [],
    future: [],
    selectedId: null,
    selectedIds: [],
    selectDrawing: (id) => set({ selectedId: id, selectedIds: id ? [id] : [] }),
    selectAllDrawings: (lockedOnly) =>
      set((state) => {
        const ids = state.drawings
          .filter((d) => d.visible !== false && (lockedOnly ? !!d.locked : !d.locked))
          .map((d) => d.id)
        return { selectedIds: ids, selectedId: ids[0] ?? null }
      }),
    removeUnlockedDrawings: () =>
      set((state) => {
        const next = state.lockAll ? state.drawings : state.drawings.filter((d) => !!d.locked)
        if (next.length === state.drawings.length) return state
        return {
          drawings: next,
          past: [...state.past.slice(-49), state.drawings],
          future: [],
          selectedId: null,
          selectedIds: []
        }
      }),
    removeDrawings: (ids) =>
      set((state) => ({
        drawings: state.lockAll
          ? state.drawings
          : state.drawings.filter((d) => !ids.includes(d.id) || d.locked),
        past: [...state.past.slice(-49), state.drawings],
        future: [],
        selectedId: null,
        selectedIds: []
      })),
    toggleLockedMany: (ids) =>
      set((state) => {
        const lock = state.drawings.some((d) => ids.includes(d.id) && !d.locked)
        return {
          drawings: state.drawings.map((d) => (ids.includes(d.id) ? { ...d, locked: lock } : d))
        }
      }),
    commitDrawing: (id, next) =>
      set((state) => ({
        drawings: state.drawings.map((d) => (d.id === id ? next : d)),
        past: [...state.past.slice(-49), state.drawings],
        future: [],
        lastStyles: rememberStyle(state.lastStyles, next.tool, next.color, next.style)
      })),
    drawingSettingsId: null,
    setDrawingSettingsId: (drawingSettingsId) => set({ drawingSettingsId }),
    drawingTemplates: [],
    lastStyles: loadLastStyles(),
    defaultTemplates: {},
    saveTemplate: (tool, name, color, style) =>
      set((state) => {
        const clean = name.trim() || 'Template'
        const existing = state.drawingTemplates.find((t) => t.tool === tool && t.name === clean)
        const tpl: DrawingTemplate = {
          id:
            existing?.id ?? 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
          name: clean,
          tool,
          color,
          style: structuredClone(style)
        }
        return {
          drawingTemplates: existing
            ? state.drawingTemplates.map((t) => (t.id === existing.id ? tpl : t))
            : [...state.drawingTemplates, tpl]
        }
      }),
    deleteTemplate: (id) =>
      set((state) => {
        const defaults = { ...state.defaultTemplates }
        for (const k of Object.keys(defaults)) if (defaults[k] === id) delete defaults[k]
        return {
          drawingTemplates: state.drawingTemplates.filter((t) => t.id !== id),
          defaultTemplates: defaults
        }
      }),
    setDefaultTemplate: (tool, id) =>
      set((state) => {
        const defaults = { ...state.defaultTemplates }
        if (id) defaults[tool] = id
        else delete defaults[tool]
        return { defaultTemplates: defaults }
      }),
    reorderTemplate: (tool, from, to) =>
      set((state) => {
        const own = state.drawingTemplates.filter((t) => t.tool === tool)
        if (from === to || from < 0 || to < 0 || from >= own.length || to >= own.length) return {}
        const [moved] = own.splice(from, 1)
        own.splice(to, 0, moved)
        let k = 0
        return {
          drawingTemplates: state.drawingTemplates.map((t) => (t.tool === tool ? own[k++] : t))
        }
      }),
    addDrawing: (d) =>
      set((state) => {
        const look = newDrawingLook(state, d.tool, d.color)
        return {
          drawings: [
            ...state.drawings,
            {
              ...d,
              color: look.color,
              style: { ...look.style, ...(d.style ?? {}) }
            }
          ],
          past: [...state.past.slice(-49), state.drawings],
          future: [],
          selectedId: d.id
        }
      }),
    updateDrawing: (id, updater) =>
      set((state) => {
        let last = state.lastStyles
        const drawings = state.drawings.map((d) => {
          if (d.id !== id) return d
          const n = updater(d)
          if (n.color !== d.color || n.style !== d.style) {
            last = rememberStyle(last, n.tool, n.color, n.style)
          }
          return n
        })
        return { drawings, lastStyles: last }
      }),
    removeDrawing: (id) =>
      set((state) => ({
        drawings: state.lockAll
          ? state.drawings
          : state.drawings.filter((d) => d.id !== id || d.locked),
        past: [...state.past.slice(-49), state.drawings],
        future: [],
        selectedId: null
      })),
    toggleVisible: (id) =>
      set((state) => ({
        drawings: state.drawings.map((d) =>
          d.id === id ? { ...d, visible: !(d.visible ?? true) } : d
        )
      })),
    toggleLocked: (id) =>
      set((state) => ({
        drawings: state.drawings.map((d) => (d.id === id ? { ...d, locked: !d.locked } : d))
      })),
    updateStyle: (id, style) =>
      set((state) => {
        const drawings = state.drawings.map((d) =>
          d.id === id
            ? {
                ...d,
                style: {
                  width: d.style?.width ?? 2,
                  dash: d.style?.dash ?? false,
                  ...d.style,
                  ...style
                }
              }
            : d
        )
        const nd = drawings.find((d) => d.id === id)
        return {
          drawings,
          lastStyles: nd
            ? rememberStyle(state.lastStyles, nd.tool, nd.color, nd.style)
            : state.lastStyles
        }
      }),
    undo: () =>
      set((state) => {
        if (state.past.length === 0) return state
        const prev = state.past[state.past.length - 1]
        return {
          drawings: prev,
          past: state.past.slice(0, -1),
          future: [state.drawings, ...state.future.slice(0, 49)],
          selectedId: null
        }
      }),
    redo: () =>
      set((state) => {
        if (state.future.length === 0) return state
        const next = state.future[0]
        return {
          drawings: next,
          future: state.future.slice(1),
          past: [...state.past.slice(-49), state.drawings],
          selectedId: null
        }
      }),
    clearAll: () =>
      set((state) => ({
        drawings: state.lockAll ? state.drawings : state.drawings.filter((d) => d.locked),
        past: [...state.past.slice(-49), state.drawings],
        future: [],
        selectedId: null,
        selectedIds: []
      }))
  }
}
