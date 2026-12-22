import { themeVar } from '../state/themeValues'
import { canvasFamily, cssColor } from './SceneCanvas'

// Shared look of the canvas and chart pieces: colours by meaning, one arrow, theme radius, fonts, dash patterns.
// Colours are returned as var(--x) strings: canvas painters pass them through cssColor, HTML takes them as is.

export type SideName = 'BUY' | 'SELL'

/** Buy = accent, sell = down. */
export const sideColor = (s: SideName): string =>
  s === 'BUY' ? 'var(--color-accent)' : 'var(--color-down)'

/** Profit = up, loss = down. */
export const pnlColor = (n: number): string => (n >= 0 ? 'var(--color-up)' : 'var(--color-down)')

/** color-mix of a colour into another (transparent by default), for CSS and canvas gradient stops. */
export const mix = (c: string, pct: number, into = 'transparent'): string =>
  'color-mix(in srgb, ' + c + ' ' + pct + '%, ' + into + ')'

/** Canvas alpha values by purpose. */
export const ALPHA = {
  tint: 0.08,
  wash: 0.15,
  area: 0.22,
  ring: 0.35,
  link: 0.8,
  chip: 0.88,
  tip: 0.96
}

/** THE small outlined button (height and padding added by the caller). */
export const SMALL_BTN =
  'rounded-md border border-border px-2 text-[11px] text-fg hover:bg-border disabled:opacity-40'

/** THE canvas pill: rounded rect filled with a theme colour, optional 1px border, radius from the theme. */
export function paintPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  o: { fill: string; stroke?: string; alpha?: number; radius?: number }
): void {
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, Math.min(h / 2, o.radius ?? themeRadius()))
  ctx.globalAlpha = o.alpha ?? 1
  ctx.fillStyle = cssColor(ctx, o.fill)
  ctx.fill()
  if (o.stroke) {
    ctx.globalAlpha = 1
    ctx.strokeStyle = cssColor(ctx, o.stroke)
    ctx.lineWidth = 1
    ctx.stroke()
  }
  ctx.restore()
}

/** Dash patterns of canvas lines. */
export const DASH = {
  trade: [6, 3] as number[],
  link: [4, 4] as number[],
  level: [10, 3, 2, 3] as number[]
}

/** Corner radius in px of the app theme (--radius-md by default); canvas painters use it instead of fixed numbers. */
export function themeRadius(name = '--radius-md', fallback = 6): number {
  const v = themeVar(name)
  const n = parseFloat(v)
  if (!Number.isFinite(n)) return fallback
  return v.endsWith('rem') ? n * 16 : n
}

/** Canvas font shorthand with the app font stack. */
export const canvasFont = (weight: number | 'bold' | 'normal', size: number): string =>
  weight + ' ' + size + 'px ' + canvasFamily()

/** Shared label row class (icon + text). */
export const LABEL_CLS = 'flex items-center gap-1.5 text-[13px] text-fg2'

/** THE order / trade arrow: open chevron with a shaft, tip at (x, y), pointing away from the candle (dir 1 = down, -1 = up). */
export function paintArrow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dir: number,
  color: string
): void {
  ctx.save()
  ctx.strokeStyle = color
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(x - 5, y + 5 * dir)
  ctx.lineTo(x, y)
  ctx.lineTo(x + 5, y + 5 * dir)
  ctx.moveTo(x, y)
  ctx.lineTo(x, y + 13 * dir)
  ctx.stroke()
  ctx.restore()
}
