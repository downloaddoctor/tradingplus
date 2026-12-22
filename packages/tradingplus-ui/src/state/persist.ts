import type {
  CanvasSettings,
  DrawingStyle,
  DrawingTemplate,
  IndicatorConfig,
  ScriptDef,
  ScriptIndicator,
  ToolType
} from './types'
import { THEME_DEFAULTS, dropLeaked } from './themeStyle'
import { COLOR } from './tokens'
import type { ThemeName } from './themeStyle'

export { THEME_DEFAULTS }
export type { ThemeName }
import { defaultStyleFor } from './drawingStyle'
import type { AccentStyle } from './themeStyle'
import { local } from '../data'
import { setRootTheme, themeVar } from './themeValues'

// Loaders/savers (through the data layer, src/data) and pure helpers for the store. Missing or corrupt values give the fallback.

export const DEFAULT_SCRIPT = `// Simple moving average
plot(ta.sma(close, input.int('length', 20)), 'sma', color.blue)
`

// ONE key for the script editor: its text plus the link to a chart indicator and a library script.
// Writes are debounced and flushed by the data layer on pagehide.
const EDITOR_KEY = 'editor'

interface EditorState {
  text: string
  ind: string | null
  def: string | null
}

let editor: EditorState | null = null

function readEditor(): EditorState {
  if (editor) return editor
  const v = local.getObject<Partial<EditorState>, null>(EDITOR_KEY, null)
  if (v) {
    editor = {
      text: typeof v.text === 'string' ? v.text : DEFAULT_SCRIPT,
      ind: v.ind ?? null,
      def: v.def ?? null
    }
  } else {
    // older builds kept these in the 'script' and 'linkedScript' keys
    const old = local.getObject<{ ind?: string | null; def?: string | null }, null>(
      'linkedScript',
      null
    )
    editor = {
      text: local.getString('script', DEFAULT_SCRIPT),
      ind: old?.ind ?? null,
      def: old?.def ?? null
    }
  }
  return editor
}

export function saveEditor(patch: Partial<EditorState>): void {
  editor = { ...readEditor(), ...patch }
  local.setObject(EDITOR_KEY, editor, 400)
}

/** The editor's link to a chart indicator / library script survives a reload; ids that no longer exist are dropped. */
export function loadLinked(
  inds: ScriptIndicator[],
  defs: { id: string }[]
): { ind: string | null; def: string | null } {
  const { ind, def } = readEditor()
  return {
    ind: ind && inds.some((i) => i.id === ind) ? ind : null,
    def: def && defs.some((d) => d.id === def) ? def : null
  }
}

// Restore the last-edited script; else the default.
export function loadSavedScript(): string {
  return readEditor().text
}

export const FAV_KEY = 'favTools'

export function loadFavs(): ToolType[] {
  const v = local.getArray<unknown, null>(FAV_KEY, null)
  if (v) return v.filter((t) => typeof t === 'string') as ToolType[]
  return ['rect', 'channel', 'fib', 'path', 'dateprice', 'long', 'short']
}

export const KEEP_EDGE_KEY = 'keepLeftEdge'

export function loadKeepLeftEdge(): boolean {
  return local.getBool(KEEP_EDGE_KEY, true)
}

export const FAV_INT_KEY = 'favIntervals'

export function loadFavIntervals(): number[] {
  const v = local.getArray<unknown, null>(FAV_INT_KEY, null)
  if (v) return v.filter((n): n is number => typeof n === 'number')
  return [60, 300, 900, 3600, 14400, 86400]
}

export const FAV_HIDDEN_KEY = 'favBarHidden'

export function loadFavBarHidden(): boolean {
  return local.getBool(FAV_HIDDEN_KEY, false)
}

const FLAGS_KEY = 'toolFlags'

interface ToolFlags {
  magnet: 'off' | 'weak' | 'strong'
  lockAll: boolean
  hideAll: boolean
}

export function loadToolFlags(): ToolFlags {
  const out: ToolFlags = { magnet: 'off', lockAll: false, hideAll: false }
  const v = local.getObject<Partial<ToolFlags>, null>(FLAGS_KEY, null)
  if (v) {
    if (v.magnet === 'weak' || v.magnet === 'strong') out.magnet = v.magnet
    out.lockAll = v.lockAll === true
    out.hideAll = v.hideAll === true
  }
  return out
}

export function saveToolFlags(patch: Partial<ToolFlags>) {
  local.setObject(FLAGS_KEY, { ...loadToolFlags(), ...patch })
}

const LAST_STYLES_KEY = 'lastStyles'

export type LastStyles = Record<string, { color: string; style: DrawingStyle }>

export function loadLastStyles(): LastStyles {
  return local.getObject<LastStyles>(LAST_STYLES_KEY, {})
}

export function rememberStyle(
  map: LastStyles,
  tool: ToolType,
  color: string,
  style: DrawingStyle | undefined
): LastStyles {
  if (!style) return map
  const out = { ...map, [tool]: { color, style: structuredClone(style) } }
  local.setObject(LAST_STYLES_KEY, out)
  return out
}

/** Current accent as a fixed hex: new drawings store it, so later accent changes never recolour them. */
export const accentHex = (): string => themeVar('--color-accent') || COLOR.accent

/** Colour and style a new drawing of this tool starts with: its last used look, else the starred template, else defaults. */
export function newDrawingLook(
  state: {
    drawingTemplates: DrawingTemplate[]
    defaultTemplates: Record<string, string>
    lastStyles: LastStyles
  },
  tool: ToolType,
  fallbackColor: string
): { color: string; style: DrawingStyle } {
  const tpl = state.drawingTemplates.find((t) => t.id === state.defaultTemplates[tool])
  const src = state.lastStyles[tool] ?? tpl
  return {
    color:
      src && src.color !== COLOR.accent ? src.color : tool === 'fib' ? fallbackColor : accentHex(),
    style: structuredClone({
      ...defaultStyleFor(tool),
      ...(tool === 'fib' ? {} : { fillColor: accentHex(), borderColor: accentHex() }),
      ...Object.fromEntries(Object.entries(src?.style ?? {}).filter(([, v]) => v !== COLOR.accent))
    })
  }
}

const IND_KEY = 'indicators'

export function loadIndicators(): IndicatorConfig[] {
  return local
    .getArray<IndicatorConfig>(IND_KEY, [])
    .filter((i) => i && typeof i.id === 'string' && typeof i.type === 'string')
    .slice(0, 5)
}

const SIND_KEY = 'scriptIndicators'

function loadScriptInds(): ScriptIndicator[] {
  return local
    .getArray<ScriptIndicator>(SIND_KEY, [])
    .filter((i) => i && typeof i.id === 'string' && typeof i.source === 'string')
}

export function saveScriptInds(list: ScriptIndicator[]) {
  local.setArray(SIND_KEY, list)
}

const LIB_KEY = 'scriptLib'

export function saveLib(list: ScriptDef[]) {
  local.setArray(LIB_KEY, list)
}

/** Script library (definitions) + chart sessions (instances). Legacy chart scripts without a
 * scriptId are grouped into library scripts by title+source (first instance id becomes the
 * script id, so its saved versions stay attached); legacy off-chart leftovers leave the chart. */
export function loadLibrary(): { scripts: ScriptDef[]; inds: ScriptIndicator[] } {
  const scripts: ScriptDef[] = local
    .getArray<ScriptDef>(LIB_KEY, [])
    .filter((s) => s && typeof s.id === 'string' && typeof s.source === 'string')
  let changed = false
  const inds: ScriptIndicator[] = []
  for (const i of loadScriptInds()) {
    let scriptId = i.scriptId
    if (!scriptId || !scripts.some((d) => d.id === scriptId)) {
      let d = scripts.find((x) => x.title === i.title && x.source === i.source)
      if (!d) {
        d = { id: i.id, title: i.title, source: i.source }
        scripts.push(d)
      }
      scriptId = d.id
      changed = true
    }
    const rec = { ...i, scriptId } as ScriptIndicator & { offChart?: boolean }
    if (rec.offChart) {
      changed = true
      continue
    }
    if ('offChart' in rec) {
      delete rec.offChart
      changed = true
    }
    inds.push(rec)
  }
  if (changed) {
    saveScriptInds(inds)
    saveLib(scripts)
  }
  return { scripts, inds }
}

const CANVAS_KEY = 'canvas'
const THEME_KEY = 'theme'
// v2 keys: older saves mixed light and dark colours in one record, so they are not reused
const canvasKey = (t: ThemeName) => CANVAS_KEY + '.v2.' + t
export function loadTheme(): ThemeName {
  return local.getString(THEME_KEY, 'dark') === 'light' ? 'light' : 'dark'
}
export function applyTheme(t: ThemeName) {
  setRootTheme(t)
  local.setString(THEME_KEY, t)
}

export function loadCanvasSettings(t: ThemeName = loadTheme()): CanvasSettings {
  const v = local.getObject<Partial<CanvasSettings>, null>(canvasKey(t), null)
  if (v) return dropLeaked({ ...THEME_DEFAULTS[t], ...v }, t)
  return { ...THEME_DEFAULTS[t] }
}

export function saveCanvasSettings(s: CanvasSettings, t: ThemeName = loadTheme()) {
  local.setObject(canvasKey(t), s, 150)
}

function mixHex(a: string, b: string, t: number): string {
  const p = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16)
  const c = [0, 1, 2].map((i) => Math.round(p(a, i) + (p(b, i) - p(a, i)) * t))
  return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('')
}

// Grid colour for any background: a faint tint towards white on dark backgrounds, towards black on light ones, so the lines stay visible.
export function gridFor(bg: string): string {
  const h = /^#[0-9a-f]{6}/i.test(bg) ? bg.slice(0, 7) : '#000000'
  const lum =
    (parseInt(h.slice(1, 3), 16) * 299 +
      parseInt(h.slice(3, 5), 16) * 587 +
      parseInt(h.slice(5, 7), 16) * 114) /
    1000
  return lum > 140 ? mixHex(h, '#000000', 0.09) : mixHex(h, '#ffffff', 0.1)
}

// An accent/background template also drives the chart canvas: background and grid follow the template surface of the active mode.
export function themedCanvas(
  cs: CanvasSettings,
  accent: AccentStyle | null,
  mode: ThemeName
): CanvasSettings {
  const surf = accent?.[mode]
  const base = THEME_DEFAULTS[mode]
  return {
    ...cs,
    background: surf ? surf.bg : base.background,
    gridColor: surf
      ? mixHex(surf.bg, mode === 'light' ? '#000000' : '#ffffff', mode === 'light' ? 0.09 : 0.1)
      : base.gridColor
  }
}
