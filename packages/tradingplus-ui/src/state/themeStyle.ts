import { local } from '../data'
import { removeRootVar, setRootVar, themeVar } from './themeValues'
import { DEFAULT_CANVAS_SETTINGS } from './types'
import type { CanvasSettings } from './types'
import { SYN_KEYS } from './themeTemplates'
import type { ThemeMode, ThemeName, EditorStyle, Surface, AccentStyle } from './themeTemplates'
export * from './themeTemplates'
export * from './themeFonts'

const ACCENT_KEY = 'themeAccent'
const EDITOR_KEY = 'themeEditor'

export function loadAccentStyle(): AccentStyle | null {
  const v = local.getObject<AccentStyle, null>(ACCENT_KEY, null)
  return v && typeof v.accent === 'string' ? v : null
}

export function loadEditorStyle(): EditorStyle | null {
  const v = local.getObject<EditorStyle, null>(EDITOR_KEY, null)
  return v && SYN_KEYS.every((k) => typeof v[k] === 'string') ? v : null
}

const SURF_VARS: Record<keyof Surface, string[]> = {
  bg: ['--color-bg'],
  raised: ['--color-raised'],
  border: ['--color-border'],
  line: ['--color-line'],
  hover: ['--color-hover2', '--color-line2']
}
const ALL_SURF_VARS = Object.values(SURF_VARS).flat()

/** Applies (or clears) accent + surface overrides for the active mode on the document root. */
export function applyAccentStyle(s: AccentStyle | null, mode: ThemeMode): void {
  for (const n of ['--color-accent', ...ALL_SURF_VARS]) removeRootVar(n)
  if (s) {
    setRootVar('--color-accent', s.accent)
    const surf = s[mode]
    if (surf) {
      for (const k of Object.keys(SURF_VARS) as (keyof Surface)[]) {
        for (const n of SURF_VARS[k]) setRootVar(n, surf[k])
      }
    }
  }
  if (s) local.setObject(ACCENT_KEY, s, 150)
  else local.remove(ACCENT_KEY)
}

/** Applies (or clears) the editor syntax colour overrides. */
export function applyEditorStyle(s: EditorStyle | null): void {
  for (const k of SYN_KEYS) removeRootVar('--color-syn-' + k)
  if (s) for (const k of SYN_KEYS) setRootVar('--color-syn-' + k, s[k])
  if (s) local.setObject(EDITOR_KEY, s, 150)
  else local.remove(EDITOR_KEY)
}

const cssVar = (n: string) => themeVar(n)

/** Colours currently in effect: the starting point when the user begins a custom theme. */
export function currentSurface(): Surface {
  return {
    bg: cssVar('--color-bg'),
    raised: cssVar('--color-raised'),
    border: cssVar('--color-border'),
    line: cssVar('--color-line'),
    hover: cssVar('--color-hover2')
  }
}

export function currentAccent(mode: ThemeMode): AccentStyle {
  return { accent: cssVar('--color-accent'), [mode]: currentSurface() }
}

export function currentEditor(): EditorStyle {
  const out = {} as EditorStyle
  for (const k of SYN_KEYS) out[k] = cssVar('--color-syn-' + k)
  return out
}

// Canvas settings are stored per theme, so light and dark each keep their own background, grid, alert line colours...
export const THEME_DEFAULTS: Record<ThemeName, CanvasSettings> = {
  dark: { ...DEFAULT_CANVAS_SETTINGS },
  light: {
    ...DEFAULT_CANVAS_SETTINGS,
    background: '#ffffff',
    gridColor: '#e6e8ee',
    textColor: '#131722',
    crosshairColor: '#434651',
    alertLinesColor: '#131722'
  }
}

// Colours that only belong to the other mode (or to an old default): a saved value equal to one of them is replaced by this mode's default on load.
const LEAKED: Record<ThemeName, Partial<Record<keyof CanvasSettings, string[]>>> = {
  light: {
    background: ['#000000'],
    gridColor: ['#1a1a1a', '#b2b5be'],
    textColor: ['#d1d4dc'],
    crosshairColor: ['#787b86'],
    alertLinesColor: ['#ffffff']
  },
  dark: {
    background: ['#ffffff'],
    gridColor: ['#b2b5be'],
    textColor: ['#131722'],
    crosshairColor: ['#434651'],
    alertLinesColor: ['#131722']
  }
}
export function dropLeaked(cs: CanvasSettings, t: ThemeName): CanvasSettings {
  const out: Record<string, unknown> = { ...cs }
  const defaults = THEME_DEFAULTS[t] as unknown as Record<string, unknown>
  for (const [key, bad] of Object.entries(LEAKED[t])) {
    if (bad && bad.includes(String(out[key]).toLowerCase())) {
      out[key] = defaults[key]
    }
  }
  return out as unknown as CanvasSettings
}
