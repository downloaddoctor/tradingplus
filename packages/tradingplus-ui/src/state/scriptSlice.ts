import type { StoreApi } from 'zustand'
import { deleteScriptVersions } from './scriptHistory'
import { loadLibrary, loadLinked, saveEditor, saveLib, saveScriptInds } from './persist'
import type { AppState } from './store'

// Script library and chart script sessions of the app store (state slice, spread into useStore).
type ScriptKeys =
  | 'scriptIndicators'
  | 'scripts'
  | 'saveScript'
  | 'addScripts'
  | 'removeScript'
  | 'addScriptIndicator'
  | 'updateScriptIndicator'
  | 'removeScriptIndicator'
  | 'scriptIndResults'
  | 'scriptIndStatus'
  | 'setScriptIndStatus'
  | 'setScriptIndResult'
  | 'sindSettingsId'
  | 'setSindSettingsId'
  | 'linkedScriptInd'
  | 'setLinkedScriptInd'
  | 'linkedScriptDef'
  | 'setLinkedScriptDef'

export function scriptSlice(set: StoreApi<AppState>['setState']): Pick<AppState, ScriptKeys> {
  const lib = loadLibrary()
  const linked = loadLinked(lib.inds, lib.scripts)
  return {
    scriptIndicators: lib.inds,
    scripts: lib.scripts,
    saveScript: (id, title, source) => {
      let defId: string = id ?? ''
      set((state) => {
        const exists = id !== null && state.scripts.some((d) => d.id === id)
        if (!exists) {
          defId = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
        }
        const scripts = exists
          ? state.scripts.map((d) => (d.id === defId ? { ...d, title, source } : d))
          : [...state.scripts, { id: defId, title, source }]
        saveLib(scripts)
        const inds = state.scriptIndicators.map((i) =>
          i.scriptId === defId && !i.versionId ? { ...i, title, source } : i
        )
        saveScriptInds(inds)
        return { scripts, scriptIndicators: inds }
      })
      return defId
    },
    addScripts: (list) =>
      set((state) => {
        const scripts = [...state.scripts, ...list]
        saveLib(scripts)
        return { scripts }
      }),
    removeScript: (id) =>
      set((state) => {
        const scripts = state.scripts.filter((d) => d.id !== id)
        saveLib(scripts)
        const gone = state.scriptIndicators.filter((i) => i.scriptId === id).map((i) => i.id)
        const inds = state.scriptIndicators.filter((i) => i.scriptId !== id)
        saveScriptInds(inds)
        void deleteScriptVersions(id)
        const results = { ...state.scriptIndResults }
        const status = { ...state.scriptIndStatus }
        for (const g of gone) {
          delete results[g]
          delete status[g]
        }
        return {
          scripts,
          scriptIndicators: inds,
          scriptIndResults: results,
          scriptIndStatus: status,
          linkedScriptDef: state.linkedScriptDef === id ? null : state.linkedScriptDef,
          linkedScriptInd:
            state.linkedScriptInd && gone.includes(state.linkedScriptInd)
              ? null
              : state.linkedScriptInd
        }
      }),
    addScriptIndicator: (title, source, inputs, scriptId, versionId) => {
      const id = 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
      set((state) => {
        let scripts = state.scripts
        let defId = scriptId
        if (!defId) {
          const hit = scripts.find((d) => d.title === title && d.source === source)
          if (hit) {
            defId = hit.id
          } else {
            defId = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
            scripts = [...scripts, { id: defId, title, source }]
            saveLib(scripts)
          }
        }
        const next = [
          ...state.scriptIndicators,
          { id, scriptId: defId, versionId, title, source, inputs }
        ]
        saveScriptInds(next)
        return { scriptIndicators: next, scripts }
      })
      return id
    },
    updateScriptIndicator: (id, patch) =>
      set((state) => {
        const next = state.scriptIndicators.map((i) => (i.id === id ? { ...i, ...patch } : i))
        saveScriptInds(next)
        return { scriptIndicators: next }
      }),
    removeScriptIndicator: (id) =>
      set((state) => {
        const next = state.scriptIndicators.filter((i) => i.id !== id)
        saveScriptInds(next)
        const rest = { ...state.scriptIndResults }
        delete rest[id]
        const restStatus = { ...state.scriptIndStatus }
        delete restStatus[id]
        return {
          scriptIndicators: next,
          scriptIndResults: rest,
          scriptIndStatus: restStatus,
          linkedScriptInd: state.linkedScriptInd === id ? null : state.linkedScriptInd
        }
      }),
    scriptIndResults: {},
    scriptIndStatus: {},
    setScriptIndStatus: (id, s) =>
      set((state) => ({ scriptIndStatus: { ...state.scriptIndStatus, [id]: s } })),
    setScriptIndResult: (id, r) =>
      set((state) => ({ scriptIndResults: { ...state.scriptIndResults, [id]: r } })),
    sindSettingsId: null,
    setSindSettingsId: (sindSettingsId) => set({ sindSettingsId }),
    linkedScriptInd: linked.ind,
    setLinkedScriptInd: (linkedScriptInd) =>
      set(() => {
        saveEditor({ ind: linkedScriptInd })
        return { linkedScriptInd }
      }),
    linkedScriptDef: linked.def,
    setLinkedScriptDef: (linkedScriptDef) =>
      set(() => {
        saveEditor({ def: linkedScriptDef })
        return { linkedScriptDef }
      })
  }
}
