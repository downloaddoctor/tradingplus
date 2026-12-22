import type { CandleStyle } from '../scale'

export const UP: [number, number, number, number] = [0.031, 0.6, 0.506, 1]
export const DOWN: [number, number, number, number] = [0.949, 0.212, 0.271, 1]
export const GRID_DEFAULT: [number, number, number, number] = [0.1, 0.1, 0.1, 0.8]

export const VOL_UP: [number, number, number, number] = [0.031, 0.6, 0.506, 0.55]
export const VOL_DOWN: [number, number, number, number] = [0.949, 0.212, 0.271, 0.55]

export const VOL_PANE_FRAC = 0.15

// Parsed-color caches: render() decodes colors per frame (background, grid, overlays), so the
// string→RGBA work is amortized over identical color strings instead of repeated every frame.
const COLOR_CACHE_MAX = 512
export const rgbCache = new Map<string, [number, number, number]>()
export const alphaCache = new Map<string, number>()

export function hexAlpha(hex: string): number {
  const hit = alphaCache.get(hex)
  if (hit !== undefined) return hit
  const c = hex.replace('#', '')
  let a = 1
  if (c.length === 8) a = Number.parseInt(c.slice(6, 8), 16) / 255
  else if (c.length === 4) a = Number.parseInt(c[3] + c[3], 16) / 255
  if (alphaCache.size > COLOR_CACHE_MAX) alphaCache.clear()
  alphaCache.set(hex, a)
  return a
}

// Returns a shared cached tuple: callers must destructure or spread it, never mutate it.
export function hexToRgb(hex: string): [number, number, number] {
  const hit = rgbCache.get(hex)
  if (hit) return hit
  let clean = hex.replace('#', '')
  if (clean.length === 8) clean = clean.slice(0, 6)
  else if (clean.length === 4) clean = clean.slice(0, 3)
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean
  const n = Number.parseInt(full, 16)
  const out: [number, number, number] =
    Number.isNaN(n) || full.length !== 6
      ? [1, 1, 1]
      : [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
  if (rgbCache.size > COLOR_CACHE_MAX) rgbCache.clear()
  rgbCache.set(hex, out)
  return out
}

// Cheap per-frame fingerprint of the candle style (replaces a per-frame JSON.stringify).
export function candleSig(c: CandleStyle | undefined): string {
  if (!c) return ''
  return (
    (c.colorByPrev ? '1' : '0') +
    (c.bodyOn ? '1' : '0') +
    (c.wickOn ? '1' : '0') +
    c.bodyUp +
    c.bodyDown +
    c.wickUp +
    c.wickDown
  )
}
