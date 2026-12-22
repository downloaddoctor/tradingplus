import type { DrawingPoint } from '../../state/store'

export interface DragState {
  type: 'move' | 'handle'
  id: string
  index: number
  startXY: { x: number; y: number }
  points: DrawingPoint[]
  startPoint: DrawingPoint
  group?: { id: string; points: DrawingPoint[] }[]
}

export interface HDef {
  x: number
  y: number
  shape: 'circle' | 'square' | 'rsquare'
  apply: (start: DrawingPoint[], data: DrawingPoint) => DrawingPoint[]
}

interface Seg {
  x1: number
  y1: number
  x2: number
  y2: number
  color?: string
  dash?: boolean
  dot?: boolean
  width?: number
}

export interface Px {
  x: number
  y: number
}

interface FillPoly {
  pts: Px[]
  color?: string
}

interface Lbl {
  anchor?: 'start' | 'end'
  x: number
  y: number
  text: string
  color?: string
}

export interface Tip {
  x: number
  y: number
  above: boolean
  lines: string[]
  fill?: string
  color?: string
  mid?: boolean
  fs?: number
  compact?: boolean
}

export interface Geo {
  segs: Seg[]
  fills: FillPoly[]
  labels: Lbl[]
  tips: Tip[]
}
