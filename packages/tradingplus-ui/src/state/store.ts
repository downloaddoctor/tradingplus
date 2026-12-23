import { create } from 'zustand'
import type { InputDef } from '@tradingplus/lang'
import { drawingsSlice } from './drawingsSlice'
import { alertsSlice } from './alertsSlice'
import { scriptSlice } from './scriptSlice'
import { local } from '../data'
import {
  applyAccentStyle,
  applyEditorStyle,
  applyFont,
  applyEditorFont,
  loadEditorFontId,
  loadAccentStyle,
  loadEditorStyle,
  loadFontId
} from './themeStyle'
import type { AccentStyle, EditorStyle } from './themeStyle'
import {
  type PlotSeriesUi,
  type TradeUi,
  type ShapeUi,
  type ReplayState,
  type FillUi,
  type ToolType,
  type DrawingStyle,
  type Drawing,
  type DrawingTemplate,
  type IndicatorType,
  type IndicatorConfig,
  INDICATOR_COLORS,
  INDICATOR_PARAM_DEFAULTS,
  type ScriptIndicator,
  type ScriptDef,
  type ScriptIndResult,
  type CanvasSettings,
  type PriceAlert,
  type AlertLogEntry
} from './types'

export * from './types'

import {
  FAV_HIDDEN_KEY,
  FAV_INT_KEY,
  FAV_KEY,
  KEEP_EDGE_KEY,
  saveEditor,
  THEME_DEFAULTS,
  accentHex,
  applyTheme,
  loadCanvasSettings,
  loadFavBarHidden,
  loadFavIntervals,
  loadFavs,
  loadIndicators,
  loadKeepLeftEdge,
  loadSavedScript,
  loadTheme,
  loadToolFlags,
  newDrawingLook,
  saveCanvasSettings,
  saveToolFlags,
  themedCanvas
} from './persist'
import type { LastStyles, ThemeName } from './persist'

export { THEME_DEFAULTS, accentHex, newDrawingLook }

export interface AppState {
  scriptHidden: boolean
  setScriptHidden: (v: boolean) => void
  settingsOpen: boolean
  setSettingsOpen: (v: boolean) => void
  script: string
  setScript: (script: string) => void
  consoleLines: string[]
  appendConsole: (line: string) => void
  appendConsoleMany: (lines: string[]) => void
  clearConsole: () => void
  running: boolean
  setRunning: (running: boolean) => void
  hlines: number[]
  setHlines: (hlines: number[]) => void
  liveMode: boolean
  setLiveMode: (liveMode: boolean) => void
  replay: ReplayState
  setReplay: (patch: Partial<ReplayState>) => void
  bgcolors: { bar: number; color: string }[]
  setBgcolors: (bgcolors: { bar: number; color: string }[]) => void
  fills: FillUi[]
  setFills: (fills: FillUi[]) => void
  alerts: { bar: number; title: string }[]
  setAlerts: (alerts: { bar: number; title: string }[]) => void
  priceAlerts: PriceAlert[]
  alertEditId: string | null
  setAlertEditId: (id: string | null) => void
  patchPriceAlert: (id: string, patch: Partial<Omit<PriceAlert, 'id'>>) => void
  untriggerPriceAlert: (id: string) => void
  chartSymbol: string
  setChartSymbol: (symbol: string) => void
  firingAlerts: string[]
  alertLog: AlertLogEntry[]
  addAlertLog: (items: Pick<AlertLogEntry, 'title' | 'symbol' | 'kind' | 'extra'>[]) => void
  clearAlertLog: () => void
  triggerPriceAlert: (id: string) => void
  addPriceAlert: (price: number) => void
  updatePriceAlert: (id: string, price: number) => void
  removePriceAlert: (id: string) => void
  trades: TradeUi[]
  setTrades: (trades: TradeUi[]) => void
  openTrade: TradeUi | null
  setOpenTrade: (t: TradeUi | null) => void
  shapes: ShapeUi[]
  setShapes: (shapes: ShapeUi[]) => void
  draws: Array<Record<string, unknown>>
  setDraws: (draws: Array<Record<string, unknown>>) => void
  scriptOverlay: boolean
  setScriptOverlay: (v: boolean) => void
  series: PlotSeriesUi[]
  setSeries: (series: PlotSeriesUi[]) => void
  scriptBarCount: number
  setScriptBarCount: (n: number) => void
  inputDefs: InputDef[]
  setInputDefs: (inputDefs: InputDef[]) => void
  inputValues: Record<string, number | string>
  setInputValue: (name: string, value: number | string) => void
  indicators: IndicatorConfig[]
  addIndicator: (type: IndicatorType) => void
  removeIndicator: (id: string) => void
  updateIndicator: (id: string, patch: Partial<Omit<IndicatorConfig, 'id' | 'type'>>) => void
  indicatorSettingsId: string | null
  setIndicatorSettingsId: (id: string | null) => void
  scriptIndicators: ScriptIndicator[]
  scripts: ScriptDef[]
  saveScript: (id: string | null, title: string, source: string) => string
  removeScript: (id: string) => void
  addScripts: (list: ScriptDef[]) => void
  addScriptIndicator: (
    title: string,
    source: string,
    inputs: Record<string, number | string>,
    scriptId?: string,
    versionId?: string
  ) => string
  updateScriptIndicator: (id: string, patch: Partial<Omit<ScriptIndicator, 'id'>>) => void
  removeScriptIndicator: (id: string) => void
  scriptIndResults: Record<string, ScriptIndResult>
  setScriptIndResult: (id: string, r: ScriptIndResult) => void
  scriptIndStatus: Record<string, { state: 'loading' | 'running' | 'done' | 'error'; ms?: number }>
  setScriptIndStatus: (
    id: string,
    s: { state: 'loading' | 'running' | 'done' | 'error'; ms?: number }
  ) => void
  linkedScriptInd: string | null
  setLinkedScriptInd: (id: string | null) => void
  linkedScriptDef: string | null
  setLinkedScriptDef: (id: string | null) => void
  sindSettingsId: string | null
  setSindSettingsId: (id: string | null) => void
  canvasSettings: CanvasSettings
  setCanvasSettings: (s: CanvasSettings) => void
  theme: ThemeName
  setTheme: (t: ThemeName) => void
  accentStyle: AccentStyle | null
  setAccentStyle: (s: AccentStyle | null) => void
  editorStyle: EditorStyle | null
  setEditorStyle: (s: EditorStyle | null) => void
  fontId: string
  setFont: (id: string) => void
  editorFontId: string
  setEditorFont: (id: string) => void
  canvasSettingsOpen: boolean
  setCanvasSettingsOpen: (v: boolean) => void
  tool: ToolType
  setTool: (tool: ToolType) => void
  favTools: ToolType[]
  reorderFavTools: (from: number, to: number) => void
  ctrlDown: boolean
  toggleFavTool: (tool: ToolType) => void
  favBarHidden: boolean
  setFavBarHidden: (v: boolean) => void
  appFullscreen: boolean | null
  setAppFullscreen: (v: boolean | null) => void
  keepLeftEdge: boolean
  setKeepLeftEdge: (v: boolean) => void
  favIntervals: number[]
  toggleFavInterval: (sec: number) => void
  drawings: Drawing[]
  drawingsBySymbol: Record<string, Drawing[]>
  past: Drawing[][]
  future: Drawing[][]
  selectedId: string | null
  selectedIds: string[]
  selectDrawing: (id: string | null) => void
  selectAllDrawings: (lockedOnly: boolean) => void
  removeDrawings: (ids: string[]) => void
  toggleLockedMany: (ids: string[]) => void
  removeUnlockedDrawings: () => void
  addDrawing: (d: Drawing) => void
  updateDrawing: (id: string, updater: (d: Drawing) => Drawing) => void
  removeDrawing: (id: string) => void
  undo: () => void
  redo: () => void
  clearAll: () => void
  drawingDrag: boolean
  magnet: 'off' | 'weak' | 'strong'
  setMagnet: (v: 'off' | 'weak' | 'strong') => void
  lockAll: boolean
  setLockAll: (v: boolean) => void
  hideAll: boolean
  setHideAll: (v: boolean) => void
  toggleVisible: (id: string) => void
  toggleLocked: (id: string) => void
  updateStyle: (id: string, style: Partial<DrawingStyle>) => void
  commitDrawing: (id: string, next: Drawing) => void
  drawingSettingsId: string | null
  setDrawingSettingsId: (id: string | null) => void
  drawingTemplates: DrawingTemplate[]
  defaultTemplates: Record<string, string>
  lastStyles: LastStyles
  saveTemplate: (tool: ToolType, name: string, color: string, style: DrawingStyle) => void
  deleteTemplate: (id: string) => void
  setDefaultTemplate: (tool: ToolType, id: string | null) => void
  reorderTemplate: (tool: ToolType, from: number, to: number) => void
}

// theme and styles apply at module load, before the first render
applyTheme(loadTheme())
const INITIAL_ACCENT = loadAccentStyle()
const INITIAL_EDITOR = loadEditorStyle()
applyAccentStyle(INITIAL_ACCENT, loadTheme())
applyEditorStyle(INITIAL_EDITOR)
const INITIAL_FONT = loadFontId()
applyFont(INITIAL_FONT)
const INITIAL_EDITOR_FONT = loadEditorFontId()
applyEditorFont(INITIAL_EDITOR_FONT)

let nextId = 0
export const drawingId = () => 'd' + Date.now().toString(36) + (nextId++).toString(36)

// the data layer debounces the write and flushes it on pagehide / hidden
function persistScript(s: string): void {
  saveEditor({ text: s })
}

export const useStore = create<AppState>((set) => ({
  scriptHidden: false,
  setScriptHidden: (scriptHidden) => set({ scriptHidden }),
  settingsOpen: false,
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  script: loadSavedScript(),
  setScript: (script) => {
    persistScript(script)
    set({ script })
  },
  consoleLines: [],
  appendConsole: (line) =>
    set((state) => ({ consoleLines: [...state.consoleLines.slice(-499), line] })),
  appendConsoleMany: (lines) =>
    set((state) => ({ consoleLines: [...state.consoleLines, ...lines].slice(-500) })),
  clearConsole: () => set({ consoleLines: [] }),
  running: false,
  setRunning: (running) => set({ running }),
  hlines: [],
  setHlines: (hlines) => set({ hlines }),
  liveMode: false,
  setLiveMode: (liveMode) => set({ liveMode }),
  replay: { active: false, playing: false, picking: false, speed: 1, time: 0 },
  setReplay: (patch) => set((state) => ({ replay: { ...state.replay, ...patch } })),
  bgcolors: [],
  setBgcolors: (bgcolors) => set({ bgcolors }),
  fills: [],
  setFills: (fills) => set({ fills }),
  alerts: [],
  setAlerts: (alerts) => set({ alerts }),
  ...alertsSlice(set),
  chartSymbol: '',
  // Each symbol keeps its own drawings (object tree): park the current set, load the next. The first symbol inherits drawings created before any symbol was set.
  setChartSymbol: (chartSymbol) =>
    set((state) => {
      if (state.chartSymbol === chartSymbol) return state
      const map = { ...state.drawingsBySymbol }
      if (state.chartSymbol) map[state.chartSymbol] = state.drawings
      return {
        chartSymbol,
        drawingsBySymbol: map,
        drawings: map[chartSymbol] ?? (state.chartSymbol === '' ? state.drawings : []),
        past: [],
        future: [],
        selectedId: null,
        selectedIds: [],
        drawingSettingsId: null
      }
    }),
  trades: [],
  setTrades: (trades) => set({ trades }),
  openTrade: null,
  setOpenTrade: (openTrade) => set({ openTrade }),
  shapes: [],
  setShapes: (shapes) => set({ shapes }),
  draws: [],
  setDraws: (draws) => set({ draws }),
  scriptOverlay: true,
  setScriptOverlay: (scriptOverlay) => set({ scriptOverlay }),
  series: [],
  setSeries: (series) => set({ series }),
  scriptBarCount: 0,
  setScriptBarCount: (scriptBarCount) => set({ scriptBarCount }),
  inputDefs: [],
  setInputDefs: (inputDefs) => set({ inputDefs }),
  inputValues: {},
  setInputValue: (name, value) =>
    set((state) => ({ inputValues: { ...state.inputValues, [name]: value } })),
  indicators: loadIndicators(),
  addIndicator: (type) =>
    set((state) => {
      if (state.indicators.length >= 5) return state
      const id = 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
      return {
        indicators: [
          ...state.indicators,
          {
            id,
            type,
            color: INDICATOR_COLORS[type],
            params: INDICATOR_PARAM_DEFAULTS[type]
          }
        ]
      }
    }),
  // chart background and grid always follow the active theme (and accent template) on start
  canvasSettings: themedCanvas(loadCanvasSettings(), INITIAL_ACCENT, loadTheme()),
  setCanvasSettings: (s) =>
    set(() => {
      saveCanvasSettings(s)
      return { canvasSettings: s }
    }),
  theme: loadTheme(),
  setTheme: (theme) =>
    set((state) => {
      saveCanvasSettings(state.canvasSettings, state.theme)
      applyTheme(theme)
      applyAccentStyle(state.accentStyle, theme)
      const cs = loadCanvasSettings(theme)
      return {
        theme,
        canvasSettings: themedCanvas(cs, state.accentStyle, theme)
      }
    }),
  accentStyle: INITIAL_ACCENT,
  setAccentStyle: (accentStyle) => {
    const st = useStore.getState()
    applyAccentStyle(accentStyle, st.theme)
    const cs = themedCanvas(st.canvasSettings, accentStyle, st.theme)
    saveCanvasSettings(cs, st.theme)
    set({ accentStyle, canvasSettings: cs })
  },
  editorFontId: INITIAL_EDITOR_FONT,
  setEditorFont: (editorFontId) => {
    applyEditorFont(editorFontId)
    set({ editorFontId })
  },
  fontId: INITIAL_FONT,
  setFont: (fontId) => {
    applyFont(fontId)
    set({ fontId })
  },
  editorStyle: INITIAL_EDITOR,
  setEditorStyle: (editorStyle) => {
    applyEditorStyle(editorStyle)
    set({ editorStyle })
  },
  canvasSettingsOpen: false,
  setCanvasSettingsOpen: (canvasSettingsOpen) => set({ canvasSettingsOpen }),
  ...scriptSlice(set),
  removeIndicator: (id) =>
    set((state) => ({ indicators: state.indicators.filter((i) => i.id !== id) })),
  updateIndicator: (id, patch) =>
    set((state) => ({
      indicators: state.indicators.map((i) => (i.id === id ? { ...i, ...patch } : i))
    })),
  indicatorSettingsId: null,
  setIndicatorSettingsId: (indicatorSettingsId) => set({ indicatorSettingsId }),
  tool: 'cursor',
  setTool: (tool) => set({ tool }),
  ctrlDown: false,
  reorderFavTools: (from, to) =>
    set((state) => {
      if (from === to || from < 0 || from >= state.favTools.length) return {}
      const next = state.favTools.slice()
      const [moved] = next.splice(from, 1)
      next.splice(Math.max(0, Math.min(to, next.length)), 0, moved)
      local.setArray(FAV_KEY, next)
      return { favTools: next }
    }),
  favTools: loadFavs(),
  toggleFavTool: (tool) =>
    set((state) => {
      const next = state.favTools.includes(tool)
        ? state.favTools.filter((t) => t !== tool)
        : [...state.favTools, tool]
      local.setArray(FAV_KEY, next)
      return { favTools: next }
    }),
  keepLeftEdge: loadKeepLeftEdge(),
  setKeepLeftEdge: (keepLeftEdge) => {
    local.setBool(KEEP_EDGE_KEY, keepLeftEdge)
    set({ keepLeftEdge })
  },
  favIntervals: loadFavIntervals(),
  toggleFavInterval: (sec) =>
    set((state) => {
      const next = state.favIntervals.includes(sec)
        ? state.favIntervals.filter((n) => n !== sec)
        : [...state.favIntervals, sec].sort((a, b) => a - b)
      local.setArray(FAV_INT_KEY, next)
      return { favIntervals: next }
    }),
  appFullscreen: null,
  setAppFullscreen: (appFullscreen) => set({ appFullscreen }),
  favBarHidden: loadFavBarHidden(),
  setFavBarHidden: (favBarHidden) => {
    local.setBool(FAV_HIDDEN_KEY, favBarHidden)
    set({ favBarHidden })
  },
  drawingDrag: false,
  magnet: loadToolFlags().magnet,
  setMagnet: (magnet) => {
    saveToolFlags({ magnet })
    set({ magnet })
  },
  lockAll: loadToolFlags().lockAll,
  setLockAll: (lockAll) => {
    saveToolFlags({ lockAll })
    set({ lockAll })
  },
  hideAll: loadToolFlags().hideAll,
  setHideAll: (hideAll) => {
    saveToolFlags({ hideAll })
    set({ hideAll })
  },
  ...drawingsSlice(set)
}))
