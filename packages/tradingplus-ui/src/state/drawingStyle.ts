import { COLOR } from './tokens'
import type { Drawing, DrawingStyle, LevelStyle, ToolType } from './types'

export interface ToolCaps {
  line: boolean
  fill: boolean
  extend: boolean
  middle: boolean
  text: boolean
  levels: boolean
}

const NONE: ToolCaps = {
  line: false,
  fill: false,
  extend: false,
  middle: false,
  text: false,
  levels: false
}

/** Which settings each drawing tool exposes in its settings dialog / selection toolbar. */
export const TOOL_CAPS: Record<ToolType, ToolCaps> = {
  cursor: NONE,
  crosshair: NONE,
  trendline: { ...NONE, line: true, extend: true, text: true },
  channel: { ...NONE, line: true, fill: true, extend: true, levels: true },
  hline: { ...NONE, line: true, text: true },
  vline: { ...NONE, line: true },
  fib: { ...NONE, line: true, fill: true, extend: true, levels: true },
  rect: { line: true, fill: true, extend: true, middle: true, text: true, levels: false },
  path: { ...NONE, line: true },
  dateprice: { ...NONE, line: true, fill: true },
  long: { ...NONE, line: true, fill: true },
  short: { ...NONE, line: true, fill: true }
}

const FIB_LEVELS: LevelStyle[] = [
  { value: 0, color: COLOR.muted, visible: true },
  { value: 0.259, color: COLOR.down, visible: true },
  { value: 0.369, color: COLOR.orange, visible: true },
  { value: 0.493, color: COLOR.green, visible: true },
  { value: 0.618, color: COLOR.up, visible: true },
  { value: 0.786, color: COLOR.cyan, visible: true },
  { value: 1, color: COLOR.muted, visible: true },
  { value: 1.259, color: COLOR.down, visible: false },
  { value: 1.369, color: COLOR.orange, visible: false },
  { value: 1.493, color: COLOR.green, visible: false },
  { value: 1.618, color: COLOR.up, visible: false },
  { value: 1.786, color: COLOR.cyan, visible: false },
  { value: 2, color: COLOR.muted, visible: false }
]

export function defaultLevels(tool: ToolType): LevelStyle[] {
  if (tool === 'fib') {
    return FIB_LEVELS.map((l) => ({ ...l }))
  }
  if (tool === 'channel') {
    return [-1, -0.5, -0.25, 0, 0.25, 0.5, 1].map((value) => ({
      value,
      visible: value === 0 || value === 0.5 || value === 1,
      dash: value !== 0 && value !== 1
    }))
  }
  return []
}

export function defaultStyleFor(tool: ToolType): DrawingStyle {
  const c = TOOL_CAPS[tool]
  const s: DrawingStyle = {
    width: 2,
    dash: false,
    fillOpacity: 0.1,
    ...(tool === 'fib' ? {} : { fillColor: COLOR.accent, borderColor: COLOR.accent, border: true })
  }
  if (c.fill) {
    s.fill =
      tool === 'rect' ||
      tool === 'fib' ||
      tool === 'dateprice' ||
      tool === 'long' ||
      tool === 'short'
  }

  if (tool === 'dateprice') {
    s.fillOpacity = 0.1
    s.fillColor = COLOR.accent
    s.border = true
    s.borderColor = COLOR.accent
    s.fontSize = 12
    s.labelColor = COLOR.white
    s.labelBg = true
    s.labelBgColor = COLOR.raised
    s.stats = 'both'
  }
  if (c.extend) s.extend = tool === 'trendline' ? 'right' : 'none'
  if (c.middle) s.middle = false
  if (c.text) {
    s.fontSize = 13
    s.bold = false
    s.italic = false
  }
  if (tool === 'rect') {
    s.hAlign = 'center'
    s.vAlign = 'middle'
  }
  if (c.levels) s.levels = defaultLevels(tool)
  if (tool === 'fib') {
    s.fillOpacity = 0.15
    s.diagColor = COLOR.muted
    s.diagWidth = 1
    s.diagDash = true
    s.diagDot = false
  }
  return s
}

/** Full style of a drawing: tool defaults overlaid with whatever the drawing stores. */
export function resolveStyle(d: Drawing): DrawingStyle {
  return { ...defaultStyleFor(d.tool), ...d.style }
}
