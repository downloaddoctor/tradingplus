import { THEME_DEFAULTS, useStore } from '../state/store'
import type {
  CanvasSettings,
  Drawing,
  DrawingTemplate,
  IndicatorConfig,
  ScriptDef,
  ScriptIndicator,
  ToolType
} from '../state/store'
import {
  FAV_HIDDEN_KEY,
  FAV_INT_KEY,
  FAV_KEY,
  loadCanvasSettings,
  loadLastStyles,
  rememberStyle,
  saveCanvasSettings
} from '../state/persist'
import type { LastStyles, ThemeName } from '../state/persist'
import { EDITOR_FONTS, FONT_TEMPLATES, SYN_KEYS } from '../state/themeStyle'
import type { AccentStyle, EditorStyle } from '../state/themeStyle'
import { importVersions, loadAllVersions } from '../state/scriptHistory'
import type { ScriptVersion } from '../state/scriptHistory'
import { mergeBundle } from '../script/scriptMerge'
import { getWatchItems, setWatchItems } from '../workspace/watchlistStore'
import type { WatchItem } from '../workspace/watchlistStore'
import { useLayouts } from '../chart/layoutManager'
import type { Layout } from '../chart/layoutManager'
import { LAB } from '../data/lab'
import { local } from '../data'

// Whole-workspace template: one JSON file with every layout (drawings per symbol, indicators, script indicators),
// the script library + versions, drawing templates, watchlist, appearance (theme, accent, fonts, canvas colours per
// theme) and toolbar favourites/flags. Import replaces all of it except scripts, which are merged (never overwritten).
// Not part of it: market data, price alerts, symbol and timeframe (session context).

const TOOLS: ToolType[] = [
  'cursor',
  'crosshair',
  'trendline',
  'hline',
  'vline',
  'fib',
  'rect',
  'channel',
  'path',
  'dateprice',
  'long',
  'short'
]

export interface ParsedTemplate {
  layouts?: { active: number; list: Layout[] }
  scripts?: ScriptDef[]
  versions?: ScriptVersion[]
  drawingTemplates?: DrawingTemplate[]
  defaultTemplates?: Record<string, string>
  lastStyles?: LastStyles
  watchlist?: WatchItem[]
  appearance?: {
    theme?: ThemeName
    accent?: AccentStyle | null
    editor?: EditorStyle | null
    font?: string
    editorFont?: string
    canvas?: Partial<Record<ThemeName, Partial<CanvasSettings>>>
  }
  toolbar?: {
    favTools?: ToolType[]
    favIntervals?: number[]
    favBarHidden?: boolean
    keepLeftEdge?: boolean
    magnet?: 'off' | 'weak' | 'strong'
    lockAll?: boolean
    hideAll?: boolean
  }
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)
const isStr = (v: unknown): v is string => typeof v === 'string'
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const isDef = (s: unknown): s is ScriptDef =>
  isObj(s) && isStr(s.id) && isStr(s.title) && isStr(s.source)

function parseLayout(l: Record<string, unknown>): Layout {
  const drawings: Record<string, Drawing[]> = {}
  if (isObj(l.drawings)) {
    for (const [sym, v] of Object.entries(l.drawings)) {
      if (Array.isArray(v)) {
        drawings[sym] = v.filter(
          (d) => isObj(d) && isStr(d.id) && isStr(d.tool) && Array.isArray(d.points)
        ) as Drawing[]
      }
    }
  }
  return {
    id: '',
    sid: isStr(l.sid) && l.sid ? l.sid : undefined,
    name: isStr(l.name) && l.name.trim() ? l.name.trim() : 'Layout',
    drawings,
    indicators: arr(l.indicators).filter(
      (i) => isObj(i) && isStr(i.id) && isStr(i.type)
    ) as IndicatorConfig[],
    scriptIndicators: arr(l.scriptIndicators).filter(
      (i) => isObj(i) && isStr(i.id) && isStr(i.source)
    ) as ScriptIndicator[]
  }
}

/** Reads and validates a template file; every section is optional and bad entries are dropped. Throws on a foreign file. */
export function parseTemplate(text: string): ParsedTemplate {
  const data: unknown = JSON.parse(text)
  if (!isObj(data) || data.app !== 'tradingplus' || data.kind !== 'template') {
    throw new Error('not a Trading+ template file')
  }
  const out: ParsedTemplate = {}
  if (isObj(data.layouts)) {
    const list = arr(data.layouts.list).filter(isObj).map(parseLayout)
    if (list.length > 0) {
      const a = Number(data.layouts.active)
      out.layouts = { active: Number.isInteger(a) ? a : 0, list }
    }
  }
  if (Array.isArray(data.scripts)) out.scripts = data.scripts.filter(isDef)
  if (Array.isArray(data.versions)) {
    out.versions = data.versions.filter(
      (v) =>
        isDef(v) &&
        typeof (v as unknown as ScriptVersion).time === 'number' &&
        isStr((v as unknown as ScriptVersion).scriptId)
    ) as ScriptVersion[]
  }
  if (Array.isArray(data.drawingTemplates)) {
    out.drawingTemplates = data.drawingTemplates.filter(
      (t) =>
        isObj(t) &&
        isStr(t.id) &&
        isStr(t.name) &&
        isStr(t.tool) &&
        isStr(t.color) &&
        isObj(t.style)
    ) as DrawingTemplate[]
  }
  if (isObj(data.defaultTemplates)) {
    out.defaultTemplates = Object.fromEntries(
      Object.entries(data.defaultTemplates).filter(([, v]) => isStr(v))
    ) as Record<string, string>
  }
  if (isObj(data.lastStyles)) {
    out.lastStyles = Object.fromEntries(
      Object.entries(data.lastStyles).filter(
        ([, v]) => isObj(v) && isStr(v.color) && isObj(v.style)
      )
    ) as LastStyles
  }
  if (Array.isArray(data.watchlist)) {
    out.watchlist = data.watchlist
      .filter((w) => isObj(w) && isStr(w.providerId) && isStr(w.symbol))
      .map((w) => ({ providerId: w.providerId as string, symbol: w.symbol as string }))
  }
  if (isObj(data.appearance)) {
    const a = data.appearance
    const ap: NonNullable<ParsedTemplate['appearance']> = {}
    if (a.theme === 'dark' || a.theme === 'light') ap.theme = a.theme
    if (a.accent === null || (isObj(a.accent) && isStr(a.accent.accent))) {
      ap.accent = a.accent as AccentStyle | null
    }
    const ed = a.editor
    if (ed === null || (isObj(ed) && SYN_KEYS.every((k) => isStr(ed[k])))) {
      ap.editor = ed as EditorStyle | null
    }
    const font = a.font
    if (isStr(font) && FONT_TEMPLATES.some((f) => f.id === font)) ap.font = font
    const efont = a.editorFont
    if (isStr(efont) && EDITOR_FONTS.some((f) => f.id === efont)) ap.editorFont = efont
    if (isObj(a.canvas)) {
      const cv: Partial<Record<ThemeName, Partial<CanvasSettings>>> = {}
      for (const m of ['dark', 'light'] as const) {
        const c = a.canvas[m]
        if (isObj(c)) cv[m] = c as Partial<CanvasSettings>
      }
      ap.canvas = cv
    }
    out.appearance = ap
  }
  if (isObj(data.toolbar)) {
    const t = data.toolbar
    const tb: NonNullable<ParsedTemplate['toolbar']> = {}
    if (Array.isArray(t.favTools)) {
      tb.favTools = t.favTools.filter((x): x is ToolType => TOOLS.includes(x as ToolType))
    }
    if (Array.isArray(t.favIntervals)) {
      tb.favIntervals = t.favIntervals.filter((n): n is number => typeof n === 'number')
    }
    if (typeof t.favBarHidden === 'boolean') tb.favBarHidden = t.favBarHidden
    if (typeof t.keepLeftEdge === 'boolean') tb.keepLeftEdge = t.keepLeftEdge
    if (t.magnet === 'off' || t.magnet === 'weak' || t.magnet === 'strong') tb.magnet = t.magnet
    if (typeof t.lockAll === 'boolean') tb.lockAll = t.lockAll
    if (typeof t.hideAll === 'boolean') tb.hideAll = t.hideAll
    out.toolbar = tb
  }
  return out
}

/** Downloads the whole workspace as one JSON file; resolves to a one-line summary. */
export async function exportTemplate(only?: ReadonlySet<TemplateSection>): Promise<string> {
  const st = useStore.getState()
  const layouts = useLayouts.getState().exportState()
  const other: ThemeName = st.theme === 'dark' ? 'light' : 'dark'
  const full = {
    app: 'tradingplus',
    kind: 'template',
    version: 1,
    exported: new Date().toISOString(),
    layouts,
    scripts: st.scripts,
    versions: await loadAllVersions(),
    drawingTemplates: st.drawingTemplates,
    defaultTemplates: st.defaultTemplates,
    lastStyles: loadLastStyles(),
    watchlist: getWatchItems(),
    appearance: {
      theme: st.theme,
      accent: st.accentStyle,
      editor: st.editorStyle,
      font: st.fontId,
      editorFont: st.editorFontId,
      canvas: { [st.theme]: st.canvasSettings, [other]: loadCanvasSettings(other) }
    },
    toolbar: {
      favTools: st.favTools,
      favIntervals: st.favIntervals,
      favBarHidden: st.favBarHidden,
      keepLeftEdge: st.keepLeftEdge,
      magnet: st.magnet,
      lockAll: st.lockAll,
      hideAll: st.hideAll
    }
  }
  const template = only
    ? {
        app: full.app,
        kind: full.kind,
        version: full.version,
        exported: full.exported,
        ...pick(full as unknown as ParsedTemplate, only)
      }
    : full
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(template, null, 2)], { type: 'application/json' })
  )
  a.download = 'tradingplus-template-' + new Date().toISOString().slice(0, 10) + '.json'
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  return (
    'Exported ' +
    layouts.list.length +
    ' layouts, ' +
    st.scripts.length +
    ' scripts and ' +
    getWatchItems().length +
    ' watchlist symbols.'
  )
}

export type TemplateSection =
  'layouts' | 'scripts' | 'drawingTemplates' | 'watchlist' | 'appearance' | 'toolbar'

export interface Chip {
  icon: string
  text: string
  title: string
}

export interface SectionInfo {
  chips?: Chip[]
  key: TemplateSection
  label: string
  detail: string
}

const SECTION_KEYS: Record<TemplateSection, (keyof ParsedTemplate)[]> = {
  layouts: ['layouts'],
  scripts: ['scripts', 'versions'],
  drawingTemplates: ['drawingTemplates', 'defaultTemplates', 'lastStyles'],
  watchlist: ['watchlist'],
  appearance: ['appearance'],
  toolbar: ['toolbar']
}

function pick(p: ParsedTemplate, only: ReadonlySet<TemplateSection>): ParsedTemplate {
  const out: Record<string, unknown> = {}
  for (const s of only) {
    for (const k of SECTION_KEYS[s]) if (p[k] !== undefined) out[k] = p[k]
  }
  return out as ParsedTemplate
}

const plural = (n: number, one: string): string => n + ' ' + one + (n === 1 ? '' : 's')

function layoutDetail(list: Layout[]): string {
  let drawings = 0
  let inds = 0
  for (const l of list) {
    for (const d of Object.values(l.drawings)) drawings += d.length
    inds += l.indicators.length + l.scriptIndicators.length
  }
  return (
    plural(list.length, 'layout') +
    ', ' +
    plural(drawings, 'drawing') +
    ', ' +
    plural(inds, 'indicator')
  )
}

function layoutChips(list: Layout[]): Chip[] {
  let drawings = 0
  let inds = 0
  for (const l of list) {
    for (const d of Object.values(l.drawings)) drawings += d.length
    inds += l.indicators.length + l.scriptIndicators.length
  }
  return [
    { icon: 'layout-dashboard', text: String(list.length), title: plural(list.length, 'layout') },
    { icon: 'pencil', text: String(drawings), title: plural(drawings, 'drawing') },
    { icon: 'trending-up', text: String(inds), title: plural(inds, 'indicator') }
  ]
}

/** One row per section a parsed file (or an export) contains, for the preview in TemplateDialog. */
export function describeTemplate(p: ParsedTemplate): SectionInfo[] {
  const out: SectionInfo[] = []
  if (p.layouts) {
    out.push({
      key: 'layouts',
      label: 'Layouts',
      chips: layoutChips(p.layouts.list),
      detail: layoutDetail(p.layouts.list)
    })
  }
  if (p.scripts) {
    out.push({
      key: 'scripts',
      label: 'Scripts',
      chips: [
        {
          icon: 'terminal',
          text: String(p.scripts.length),
          title: plural(p.scripts.length, 'script')
        },
        {
          icon: 'layers',
          text: String(p.versions?.length ?? 0),
          title: plural(p.versions?.length ?? 0, 'saved version')
        }
      ],
      detail:
        plural(p.scripts.length, 'script') + ', ' + plural(p.versions?.length ?? 0, 'saved version')
    })
  }
  if (p.drawingTemplates || p.defaultTemplates || p.lastStyles) {
    out.push({
      key: 'drawingTemplates',
      label: 'Drawing templates',
      detail: plural(p.drawingTemplates?.length ?? 0, 'template') + ' and last used styles'
    })
  }
  if (p.watchlist) {
    out.push({
      key: 'watchlist',
      label: 'Watchlist',
      chips: [
        {
          icon: 'list',
          text: String(p.watchlist.length),
          title: plural(p.watchlist.length, 'symbol')
        }
      ],
      detail: plural(p.watchlist.length, 'symbol')
    })
  }
  if (p.appearance) {
    out.push({
      key: 'appearance',
      label: 'Appearance',
      detail: 'Theme, accent, fonts and chart colours'
    })
  }
  if (p.toolbar) {
    out.push({
      key: 'toolbar',
      label: 'Toolbar',
      detail: 'Favourite tools and intervals, magnet and lock'
    })
  }
  return out
}

/** The same rows for what an export would contain right now. */
export async function describeCurrent(): Promise<SectionInfo[]> {
  const st = useStore.getState()
  return describeTemplate({
    layouts: useLayouts.getState().exportState(),
    scripts: st.scripts,
    versions: await loadAllVersions(),
    drawingTemplates: st.drawingTemplates,
    watchlist: getWatchItems(),
    appearance: {},
    toolbar: {}
  })
}

function setLs(key: string, value: string): void {
  try {
    local.setRaw(key, value)
  } catch {
    // storage blocked: the setting lasts for this session only
  }
}

/** Applies a parsed template to the live app and its storage; resolves to a one-line summary. */
export async function applyTemplate(
  parsed: ParsedTemplate,
  only?: ReadonlySet<TemplateSection>
): Promise<string> {
  if (LAB) throw new Error('not available in the test lab')
  const p = only ? pick(parsed, only) : parsed
  if (p.layouts && !useLayouts.getState().ready)
    throw new Error('the app is still starting, try again')
  const st = useStore.getState()

  // 1. scripts: merged into the library; ids that had to change are remapped in the layouts below
  let ids = new Map<string, string>()
  let added = 0
  if (p.scripts) {
    const have = new Set(p.scripts.map((s) => s.id))
    const versions = (p.versions ?? []).filter((v) => v.scriptId && have.has(v.scriptId))
    const m = mergeBundle(st.scripts, { scripts: p.scripts, versions })
    ids = m.ids
    added = m.added.length
    if (added > 0) st.addScripts(m.added)
    await importVersions(m.versions)
  }

  // 2. layouts
  if (p.layouts) {
    const list = p.layouts.list.map((l) => ({
      ...l,
      scriptIndicators: l.scriptIndicators.map((i) => ({
        ...i,
        scriptId: i.scriptId ? (ids.get(i.scriptId) ?? i.scriptId) : i.scriptId
      }))
    }))
    useLayouts.getState().importState(list, p.layouts.active)
  }

  // 3. drawing templates (persisted by the subscriber in main.tsx) and last used styles
  if (p.drawingTemplates || p.defaultTemplates) {
    useStore.setState({
      drawingTemplates: p.drawingTemplates ?? st.drawingTemplates,
      defaultTemplates: p.defaultTemplates ?? st.defaultTemplates
    })
  }
  if (p.lastStyles) {
    let m: LastStyles = {}
    for (const [tool, v] of Object.entries(p.lastStyles)) {
      m = rememberStyle(m, tool as ToolType, v.color, v.style)
    }
    useStore.setState({ lastStyles: m })
  }

  // 4. watchlist
  if (p.watchlist) setWatchItems(p.watchlist)

  // 5. appearance: theme first (it saves the old canvas set), canvas colours last so nothing overwrites them
  const a = p.appearance
  if (a) {
    const theme = a.theme ?? st.theme
    if (theme !== st.theme) st.setTheme(theme)
    if (a.accent !== undefined) st.setAccentStyle(a.accent)
    if (a.editor !== undefined) st.setEditorStyle(a.editor)
    if (a.font) st.setFont(a.font)
    if (a.editorFont) st.setEditorFont(a.editorFont)
    if (a.canvas) {
      const other: ThemeName = theme === 'dark' ? 'light' : 'dark'
      const o = a.canvas[other]
      if (o) saveCanvasSettings({ ...THEME_DEFAULTS[other], ...o }, other)
      const c = a.canvas[theme]
      if (c) st.setCanvasSettings({ ...THEME_DEFAULTS[theme], ...c })
    }
  }

  // 6. toolbar favourites and flags
  const t = p.toolbar
  if (t) {
    if (t.favTools) {
      setLs(FAV_KEY, JSON.stringify(t.favTools))
      useStore.setState({ favTools: t.favTools })
    }
    if (t.favIntervals) {
      const fi = [...t.favIntervals].sort((x, y) => x - y)
      setLs(FAV_INT_KEY, JSON.stringify(fi))
      useStore.setState({ favIntervals: fi })
    }
    if (t.favBarHidden !== undefined) {
      setLs(FAV_HIDDEN_KEY, t.favBarHidden ? '1' : '0')
      useStore.setState({ favBarHidden: t.favBarHidden })
    }
    if (t.keepLeftEdge !== undefined) st.setKeepLeftEdge(t.keepLeftEdge)
    if (t.magnet) st.setMagnet(t.magnet)
    if (t.lockAll !== undefined) st.setLockAll(t.lockAll)
    if (t.hideAll !== undefined) st.setHideAll(t.hideAll)
  }

  const parts = describeTemplate(p).map((s) => s.label.toLowerCase())
  return (
    'Imported ' + parts.join(', ') + (p.scripts ? ' (' + plural(added, 'new script') + ').' : '.')
  )
}
