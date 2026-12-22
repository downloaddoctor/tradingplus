import { cssColor } from './SceneCanvas'

/** THE replay cut look: the future (right of x) dimmed, a glowing accent line at x. Region-local coordinates. */
export function paintReplayCut(ctx: CanvasRenderingContext2D, x: number, w: number, h: number) {
  ctx.fillStyle = cssColor(ctx, 'var(--color-dim)')
  ctx.fillRect(x, 0, Math.max(0, w - x), h)
  const accent = cssColor(ctx, 'var(--color-accent)')
  ctx.fillStyle = accent
  ctx.shadowColor = accent
  ctx.shadowBlur = 6
  ctx.fillRect(x - 1.5, 0, 3, h)
  ctx.shadowBlur = 0
}
