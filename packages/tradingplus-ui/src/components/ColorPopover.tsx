import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { placePopup, triggerAxis } from './placePopup'

const HUES = [
  '#f23645',
  '#ff9800',
  '#f5c542',
  '#4caf50',
  '#089981',
  '#00bcd4',
  '#2962ff',
  '#673ab7',
  '#9c27b0',
  '#e91e63'
]
const GRAYS = [
  '#ffffff',
  '#d1d4dc',
  '#b2b5be',
  '#787b86',
  '#3a3a3a',
  '#363a45',
  '#2a2e39',
  '#262626',
  '#0c0c0c',
  '#000000'
]
const THICKNESS = [1, 2, 3, 4]
const CHECKER =
  'conic-gradient(var(--color-muted) 25%, var(--color-border) 0 50%, var(--color-muted) 0 75%, var(--color-border) 0)'
const POP_W = 244
const POP_H = 430

const hex2 = (n: number) => Math.round(n).toString(16).padStart(2, '0')
const mix = (hex: string, target: number, t: number) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  return '#' + c.map((v) => hex2(v + (target - v) * t)).join('')
}
const ROWS: string[][] = [
  GRAYS,
  HUES,
  ...[0.75, 0.55, 0.35, 0.15].map((t) => HUES.map((h) => mix(h, 255, t))),
  ...[0.2, 0.4, 0.6].map((t) => HUES.map((h) => mix(h, 0, t)))
]

const base = (c: string) => c.slice(0, 7).toLowerCase()
const alphaOf = (c: string) => (c.length === 9 ? parseInt(c.slice(7), 16) / 255 : 1)
const withAlpha = (c: string, a: number) => base(c) + (a >= 1 ? '' : hex2(a * 255))

export type LineStyle = 'solid' | 'dashed' | 'dotted'
export const lineOf = (dash?: boolean, dot?: boolean): LineStyle =>
  dot ? 'dotted' : dash ? 'dashed' : 'solid'
export const flagsOf = (l: LineStyle) => ({ dash: l === 'dashed', dot: l === 'dotted' })

const dashArray = (l: LineStyle, big: boolean) =>
  l === 'dashed' ? (big ? '6 4' : '4 3') : l === 'dotted' ? (big ? '1.5 4' : '1.5 3') : undefined

export function LineSample({
  line,
  color,
  width,
  length
}: {
  line: LineStyle
  color: string
  width: number
  length: number
}) {
  return (
    <svg width={length} height={8} className="block">
      <line
        x1={2}
        y1={4}
        x2={length - 2}
        y2={4}
        stroke={color}
        strokeWidth={width}
        strokeDasharray={dashArray(line, length > 40)}
        strokeLinecap={line === 'dotted' ? 'round' : 'butt'}
      />
    </svg>
  )
}

export interface ColorPopoverProps {
  color: string
  onColor: (c: string) => void
  /** When set, opacity is controlled separately from the colour string. */
  opacity?: number
  onOpacity?: (a: number) => void
  width?: number
  onWidth?: (w: number) => void
  line?: LineStyle
  onLine?: (l: LineStyle) => void
  trigger?: ReactNode
  title?: string
  dim?: boolean
}

/** Colour button: opens a palette with opacity, thickness and line style. */
export function ColorPopover({
  color,
  onColor,
  opacity,
  onOpacity,
  width,
  onWidth,
  line,
  onLine,
  trigger,
  title,
  dim
}: ColorPopoverProps) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  const btnRef = useRef<HTMLButtonElement>(null)
  const popRef = useRef<HTMLDivElement>(null)
  const [custom, setCustom] = useState<string[]>([])
  const separate = opacity !== undefined && !!onOpacity
  const alpha = separate ? (opacity as number) : alphaOf(color)
  const shown = separate ? withAlpha(color, alpha) : color

  useEffect(() => {
    if (!pos) return
    const down = (e: MouseEvent) => {
      const t = e.target as Node
      if (popRef.current?.contains(t) || btnRef.current?.contains(t)) return
      setPos(null)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation()
        setPos(null)
      }
    }
    window.addEventListener('mousedown', down)
    window.addEventListener('keydown', key, true)
    return () => {
      window.removeEventListener('mousedown', down)
      window.removeEventListener('keydown', key, true)
    }
  }, [pos])

  // orientation from the bar the trigger sits in (its parent's width and height): vertical bar = flyout to the right
  const axisOf = (el: HTMLElement) => triggerAxis(el)
  const toggle = () => {
    if (pos) return setPos(null)
    const b = btnRef.current
    const r = b?.getBoundingClientRect()
    if (!b || !r) return
    const p = placePopup(r, POP_W, POP_H, 4, axisOf(b))
    setPos({ x: p.x, y: p.y })
  }
  // re-place with the real measured size (the first placement used an estimate)
  useLayoutEffect(() => {
    const el = popRef.current
    const b = btnRef.current
    if (!pos || !el || !b) return
    const p = placePopup(b.getBoundingClientRect(), el.offsetWidth, el.offsetHeight, 4, axisOf(b))
    if (p.x !== pos.x || p.y !== pos.y) setPos({ x: p.x, y: p.y })
  })

  const pick = (c: string) => onColor(separate ? base(c) : withAlpha(c, alpha))
  const choose = (hex: string) => pick(hex)
  const remember = (hex: string) =>
    setCustom((l) =>
      ROWS.some((r) => r.includes(hex)) || l.includes(hex) ? l : [hex, ...l].slice(0, 8)
    )
  const setAlpha = (a: number) => (separate ? onOpacity!(a) : onColor(withAlpha(color, a)))
  const lineW = Math.min(4, Math.max(1, width ?? 1.5))
  const sampleColor = line === 'solid' || line === undefined ? shown : shown

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={toggle}
        title={title}
        className={
          trigger
            ? 'relative flex h-8 w-8 flex-col items-center justify-center rounded-md text-fg2 hover:bg-border'
            : 'flex h-9 items-center gap-2.5 rounded-md border bg-bg px-1.5 ' +
              (pos ? 'border-accent' : 'border-border hover:border-border2') +
              (dim ? ' opacity-50' : '')
        }
      >
        {trigger ?? (
          <span
            className="relative block h-6 w-6 overflow-hidden rounded-md"
            style={{ backgroundImage: CHECKER, backgroundSize: '8px 8px' }}
          >
            <span className="absolute inset-0" style={{ background: shown }} />
          </span>
        )}
        {!trigger && line !== undefined && (
          <span className="pe-1">
            <LineSample line={line} color={sampleColor} width={lineW} length={36} />
          </span>
        )}
      </button>
      {pos &&
        createPortal(
          <div
            ref={popRef}
            className="fixed z-[var(--z-modal)] overflow-y-auto rounded-lg border border-border bg-bg p-3 op-shadow-pop"
            style={{
              left: pos.x,
              top: pos.y,
              width: POP_W,
              maxHeight: window.innerHeight - 16
            }}
          >
            <div className="flex flex-col gap-1">
              {ROWS.map((row, ri) => (
                <div key={ri} className={'grid grid-cols-10 gap-1 ' + (ri === 1 ? 'mb-2' : '')}>
                  {row.map((c) => (
                    <button
                      key={c}
                      type="button"
                      title={c}
                      onClick={() => choose(c)}
                      className={
                        'aspect-square w-full rounded-sm ' +
                        (base(color) === c
                          ? 'outline outline-2 outline-offset-1 outline-fg'
                          : 'hover:brightness-125')
                      }
                      style={{ background: c }}
                    />
                  ))}
                </div>
              ))}
            </div>
            <div className="my-3 border-t border-border" />
            <div className="flex flex-wrap items-center gap-1">
              {custom.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => pick(c)}
                  className="h-[18px] w-[18px] rounded-sm"
                  style={{ background: c }}
                />
              ))}
              <label
                title="Custom colour"
                className="relative flex h-[18px] w-[18px] cursor-pointer items-center justify-center rounded-sm border border-border2 text-fg hover:bg-border"
              >
                <svg width="10" height="10" viewBox="0 0 10 10" className="block">
                  <path d="M5 1v8M1 5h8" stroke="currentColor" strokeWidth="1.5" fill="none" />
                </svg>
                <input
                  type="color"
                  value={base(color)}
                  onChange={(e) => choose(e.target.value)}
                  onBlur={() => remember(base(color))}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                />
              </label>
            </div>
            <div className="mt-3 flex items-center gap-3">
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(alpha * 100)}
                onChange={(e) => setAlpha(Number(e.target.value) / 100)}
                className="op-alpha flex-1"
                style={{
                  backgroundImage: `linear-gradient(to right, transparent, ${base(color)}), ${CHECKER}`,
                  backgroundSize: '100% 100%, 8px 8px'
                }}
              />
              <span className="flex h-8 w-14 items-center justify-center rounded-md border border-border2 text-xs text-fg">
                {Math.round(alpha * 100)}%
              </span>
            </div>
            {onWidth && width !== undefined && (
              <div className="mt-2 grid grid-cols-4 overflow-hidden rounded-md border border-border2">
                {THICKNESS.map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => onWidth(w)}
                    className={
                      'flex h-9 items-center justify-center border-s border-border2 first:border-s-0 hover:bg-raised ' +
                      (Math.round(width) === w ? 'bg-border' : '')
                    }
                  >
                    <span className="block w-[22px] bg-fg" style={{ height: w }} />
                  </button>
                ))}
              </div>
            )}
            {onLine && line !== undefined && (
              <div className="mt-2 grid grid-cols-3 overflow-hidden rounded-md border border-border2">
                {(['solid', 'dashed', 'dotted'] as LineStyle[]).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => onLine(d)}
                    className={
                      'flex h-9 items-center justify-center border-s border-border2 first:border-s-0 hover:bg-raised ' +
                      (line === d ? 'bg-border' : '')
                    }
                  >
                    <LineSample line={d} color="var(--color-fg)" width={2} length={44} />
                  </button>
                ))}
              </div>
            )}
          </div>,
          document.body
        )}
    </>
  )
}
