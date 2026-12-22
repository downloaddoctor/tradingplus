import type { Side } from '../trading/paperEngine'
import { local } from '../data'
import { currentFontStack } from '../state/themeValues'

// Layout model of the order / position chips (types, geometry constants, text measuring, shape helpers).
// Used by TradeLines.tsx, which owns state, painting and hit areas.

export type Level = 'sl' | 'tp'

export interface Group {
  key: string
  side: Side
  qty: number
  label: string
  // label while the chip is dragged to this price
  labelAt?: (price: number) => string
  labelColor?: string
  price: number
  color: string
  sl?: number
  tp?: number
  // imported report position: shown as a line and chip only, no TP / SL handles
  noLevels?: boolean
  move?: (price: number) => void
  remove?: () => void
  setLevel: (k: Level, price: number | undefined) => void
}

const TP = 'var(--color-up)'
const SL = 'var(--color-orange)'
export const LEVELS: Array<[Level, string, string, string]> = [
  ['tp', 'TP', TP, 'take profit'],
  ['sl', 'SL', SL, 'stop loss']
]

// chip geometry in px: left edge measured from the plot's right edge
const CHIP_X = 208
export const BOX_H = 20
export const TIP = 8
export const GRIP = 16
export const TAG_W = 42
export const TAG_PATH =
  'M5 .5H30Q32 .5 33.5 2L40 8.5Q41.5 10 40 11.5L33.5 18Q32 19.5 30 19.5H5Q.5 19.5 .5 15V5Q.5 .5 5 .5Z'

export interface Cell {
  text: string
  sub?: string
  // fits the text plus padding
  w: number
}

let measureCtx: CanvasRenderingContext2D | null = null
function textW(s: string, size = 11): number {
  if (!measureCtx) {
    measureCtx = document.createElement('canvas').getContext('2d')
  }
  if (!measureCtx) return s.length * 6
  measureCtx.font = '600 ' + size + 'px ' + currentFontStack()
  return measureCtx.measureText(s).width
}
export const cell = (text: string, sub?: string): Cell => ({
  text,
  sub,
  w: Math.ceil(textW(text) + (sub ? textW(sub, 9) + 3 : 0)) + 16
})
export const sum = (cells: Cell[]) => cells.reduce((a, c) => a + c.w, 0)

// the position chip can be dragged sideways: distance of the chips' left edge from the plot's right edge, remembered
export const CHIP_KEY = 'tradeChipX'
export function readChipX(): number {
  return local.getNumber(CHIP_KEY, CHIP_X, (v) => v >= 60)
}

export interface LevelLay {
  k: Level
  short: string
  color: string
  id: string
  level: number
  cells: Cell[]
  w: number
  title: string
}
export interface HandleLay {
  k: Level
  short: string
  color: string
  name: string
  id: string
  above: boolean
}
export interface GroupLay {
  g: Group
  price: number
  active: boolean
  cells: Cell[]
  w: number
  levels: LevelLay[]
  handles: HandleLay[]
}

export function grip(ctx: CanvasRenderingContext2D, x: number, y: number) {
  for (const dy of [-4, 0, 4])
    for (const dx of [0, 4]) {
      ctx.beginPath()
      ctx.arc(x + dx, y + dy, 1.1, 0, Math.PI * 2)
      ctx.fill()
    }
}

// box with a pointed right end (tip) or plain rounded box; sq = square left corners
export function boxPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  tip: boolean,
  sq: boolean
) {
  const t = y - BOX_H / 2
  const b = y + BOX_H / 2
  const r = sq ? 0 : 5
  ctx.beginPath()
  if (!tip) {
    ctx.roundRect(x, t, w, BOX_H, sq ? [0, 5, 5, 0] : 5)
    return
  }
  ctx.moveTo(x + r, t)
  ctx.lineTo(x + w, t)
  ctx.lineTo(x + w + TIP, y)
  ctx.lineTo(x + w, b)
  ctx.lineTo(x + r, b)
  if (r) {
    ctx.arcTo(x, b, x, b - r, r)
    ctx.lineTo(x, t + r)
    ctx.arcTo(x, t, x + r, t, r)
  } else {
    ctx.lineTo(x, b)
    ctx.lineTo(x, t)
  }
  ctx.closePath()
}
