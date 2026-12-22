// Resolved theme values kept in one place: canvas painters read colours and the font from here instead of asking
// getComputedStyle on every repaint. Root values are cached per variable. Every write to the root's theme state goes
// through setRootVar / removeRootVar / setRootTheme, which clear the cache, so no caller invalidates by hand
// (check-arch bans direct writes elsewhere). Variables can derive from each other, so a write clears the whole cache.

const DEFAULT_FONT = 'Inter, system-ui, -apple-system, sans-serif'

const vals = new Map<string, string>()

/** Value of a theme CSS variable of the document root ('--color-up'): resolved once, kept until the next root write. */
export function themeVar(name: string): string {
  let v = vals.get(name)
  if (v === undefined) {
    v = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
    vals.set(name, v)
  }
  return v
}

/**
 * Layout variable that React sets inline on an ancestor (--price-w): read from the nearest inline declaration
 * walking up from `el`, so it needs no style recalculation and is never stale (the DOM is committed before layout effects).
 */
export function inlineVar(name: string, el: Element): string {
  for (let p: Element | null = el; p; p = p.parentElement) {
    const v = (p as HTMLElement).style?.getPropertyValue(name)
    if (v) return v.trim()
  }
  return ''
}

/** Sets a CSS variable on the document root and resets the cached theme values. */
export function setRootVar(name: string, value: string): void {
  document.documentElement.style.setProperty(name, value)
  vals.clear()
}

/** Removes a CSS variable override from the document root and resets the cached theme values. */
export function removeRootVar(name: string): void {
  document.documentElement.style.removeProperty(name)
  vals.clear()
}

/** Sets the colour mode (data-theme) on the document root and resets the cached theme values. */
export function setRootTheme(mode: string): void {
  document.documentElement.dataset.theme = mode
  vals.clear()
}

/** App font stack in effect (the --font-app variable applyFont sets). */
export const currentFontStack = (): string => themeVar('--font-app') || DEFAULT_FONT
