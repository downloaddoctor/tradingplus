import { local } from '../data'
import { setRootVar } from './themeValues'

// UI and editor font templates, their saved choice and the font loading.

// App font. css = Google Fonts family spec loaded on demand (the service worker caches it for offline);
// null = already available (Inter is imported in styles.css, system needs no download).
export interface FontTemplate {
  id: string
  name: string
  family: string
  css: string | null
  note: string
}

export const FONT_TEMPLATES: FontTemplate[] = [
  { id: 'inter', name: 'Inter', family: 'Inter', css: null, note: 'Neutral UI sans (default)' },
  {
    id: 'roboto',
    name: 'Roboto',
    family: 'Roboto',
    css: 'Roboto:wght@400;500;700',
    note: 'Compact, familiar'
  },
  {
    id: 'plex',
    name: 'IBM Plex Sans',
    family: 'IBM Plex Sans',
    css: 'IBM+Plex+Sans:wght@400;500;600;700',
    note: 'Technical, clear numerals'
  },
  {
    id: 'manrope',
    name: 'Manrope',
    family: 'Manrope',
    css: 'Manrope:wght@400;500;600;700',
    note: 'Modern geometric'
  },
  {
    id: 'dmsans',
    name: 'DM Sans',
    family: 'DM Sans',
    css: 'DM+Sans:wght@400;500;600;700',
    note: 'Clean minimal'
  },
  {
    id: 'jetbrains',
    name: 'JetBrains Mono',
    family: 'JetBrains Mono',
    css: 'JetBrains+Mono:wght@400;500;700',
    note: 'Monospace, aligned digits'
  },
  { id: 'system', name: 'System UI', family: '', css: null, note: 'Native OS font, no download' }
]

const FONT_KEY = 'themeFont'

// Shared by the app font and the editor font: one stylesheet link and one stored id per slot.
function syncFontLink(linkId: string, css: string | null): void {
  let link = document.getElementById(linkId) as HTMLLinkElement | null
  if (css) {
    const href = 'https://fonts.googleapis.com/css2?family=' + css + '&display=swap'
    if (!link) {
      link = document.createElement('link')
      link.id = linkId
      link.rel = 'stylesheet'
      document.head.appendChild(link)
    }
    if (link.href !== href) link.href = href
  } else if (link) {
    link.remove()
  }
}

function pickFontId(key: string, list: { id: string }[], fallback: string): string {
  const v = local.getString(key, '')
  return list.some((f) => f.id === v) ? v : fallback
}

function saveFontId(key: string, id: string, def: string): void {
  if (id === def) local.remove(key)
  else local.setString(key, id)
}

export const loadFontId = (): string => pickFontId(FONT_KEY, FONT_TEMPLATES, 'inter')

/** Applies the app font (--font-app on the root), loads its stylesheet if needed and persists the choice. */
export function applyFont(id: string): void {
  const t = FONT_TEMPLATES.find((f) => f.id === id) ?? FONT_TEMPLATES[0]
  const stack = (t.family ? "'" + t.family + "', " : '') + 'system-ui, -apple-system, sans-serif'
  setRootVar('--font-app', stack)
  syncFontLink('tradingplus-font', t.css)
  // Canvas text reads the computed font, so repaint once the face is ready.
  if (t.family && document.fonts) {
    document.fonts
      .load('400 12px "' + t.family + '"')
      .then(() => window.dispatchEvent(new Event('resize')))
      .catch(() => {})
  } else {
    window.dispatchEvent(new Event('resize'))
  }
  saveFontId(FONT_KEY, id, 'inter')
}

// Code editor font (script editor only). Ligature fonts work because textarea and highlight layer share the face.
export type EditorFont = FontTemplate

export const EDITOR_FONTS: EditorFont[] = [
  {
    id: 'default',
    name: 'System mono',
    family: '',
    css: null,
    note: 'Native monospace, no download'
  },
  {
    id: 'fira',
    name: 'Fira Code',
    family: 'Fira Code',
    css: 'Fira+Code:wght@400;500;700',
    note: 'Ligatures: => != >='
  },
  {
    id: 'jetbrains',
    name: 'JetBrains Mono',
    family: 'JetBrains Mono',
    css: 'JetBrains+Mono:wght@400;500;700',
    note: 'Tall x-height, ligatures'
  },
  {
    id: 'cascadia',
    name: 'Cascadia Code',
    family: 'Cascadia Code',
    css: 'Cascadia+Code:wght@400;500;700',
    note: 'Windows Terminal look'
  },
  {
    id: 'sourcecode',
    name: 'Source Code Pro',
    family: 'Source Code Pro',
    css: 'Source+Code+Pro:wght@400;500;700',
    note: 'Adobe, very readable'
  },
  {
    id: 'plexmono',
    name: 'IBM Plex Mono',
    family: 'IBM Plex Mono',
    css: 'IBM+Plex+Mono:wght@400;500;700',
    note: 'Technical, sharp'
  },
  {
    id: 'robotomono',
    name: 'Roboto Mono',
    family: 'Roboto Mono',
    css: 'Roboto+Mono:wght@400;500;700',
    note: 'Neutral, compact'
  },
  {
    id: 'inconsolata',
    name: 'Inconsolata',
    family: 'Inconsolata',
    css: 'Inconsolata:wght@400;500;700',
    note: 'Narrow, classic'
  },
  {
    id: 'ubuntumono',
    name: 'Ubuntu Mono',
    family: 'Ubuntu Mono',
    css: 'Ubuntu+Mono:wght@400;700',
    note: 'Narrow, friendly'
  }
]

const EDITOR_FONT_KEY = 'themeEditorFont'

export const loadEditorFontId = (): string => pickFontId(EDITOR_FONT_KEY, EDITOR_FONTS, 'default')

/** Applies the editor font (--font-editor on the root), loads its stylesheet if needed and persists the choice. */
export function applyEditorFont(id: string): void {
  const t = EDITOR_FONTS.find((f) => f.id === id) ?? EDITOR_FONTS[0]
  const stack = (t.family ? "'" + t.family + "', " : '') + 'ui-monospace, Consolas, monospace'
  setRootVar('--font-editor', stack)
  syncFontLink('tradingplus-editor-font', t.css)
  saveFontId(EDITOR_FONT_KEY, id, 'default')
}
