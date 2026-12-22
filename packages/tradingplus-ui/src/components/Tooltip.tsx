import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

// THE one tooltip of the app. A single <GlobalTooltip /> (mounted once in App.tsx) shows every hint:
//  - any element with a plain title="..." attribute is picked up automatically (the native tooltip is suppressed);
//  - <Tooltip title text shortcut> wraps an element and sets the same data attributes.
// '[Ctrl + Z]' anywhere in a title becomes key chips; every bracket is its own shortcut on its own line.
// 'Title: details' is split into a bold title and a muted line.

const SRC = 'data-tip-src'
const DELAY = 400
const GAP = 8

type Combo = string[]

interface Tip {
  title: string
  text: string
  keys: Combo[]
  rect: DOMRect
}

const KEY =
  /^(?:(?:Ctrl|Alt|Shift|Cmd|Meta)\+.+|Esc|Enter|Space|Left|Right|Up|Down|Del|Tab|Backspace|F\d{1,2}|[A-Za-z0-9/?.,;'[\]`=-])$/

const combo = (s: string): Combo =>
  s
    .split('+')
    .map((k) => k.trim())
    .filter(Boolean)

function parse(raw: string): { title: string; text: string; keys: Combo[] } {
  let title = raw.trim()
  let keys: Combo[] = []
  // '[Ctrl + Z]' anywhere in the text becomes key chips (spaces around + are optional); two brackets = two lines
  const all = [...title.matchAll(/\s*\[([^[\]]+)\]/g)]
  if (all.length) {
    keys = all.map((m) => combo(m[1])).filter((c) => c.length)
    title = title.replace(/\s*\[([^[\]]+)\]/g, '').trim()
  } else {
    // '(Ctrl+Z)' at the end works too
    const m = /\s*\(([^()]*)\)\s*$/.exec(title)
    if (m && KEY.test(m[1].replace(/\s*\+\s*/g, '+').trim())) {
      keys = [combo(m[1])]
      title = title.slice(0, m.index).trim()
    }
  }
  let text = ''
  const i = title.indexOf(': ')
  if (i > 0) {
    text = title.slice(i + 2).trim()
    title = title.slice(0, i).trim()
  }
  return { title, text, keys }
}

function read(el: HTMLElement): { title: string; text: string; keys: Combo[] } | null {
  const own = el.getAttribute('title')
  if (own !== null) {
    // take over from the native tooltip, keep an accessible name
    if (own && !el.getAttribute('aria-label') && !el.textContent?.trim())
      el.setAttribute('aria-label', own)
    el.setAttribute(SRC, own)
    el.removeAttribute('title')
  }
  const src = el.getAttribute(SRC)
  const dt = el.dataset.tipTitle
  if (dt !== undefined) {
    return {
      title: dt,
      text: el.dataset.tipText ?? '',
      keys: el.dataset.tipKeys
        ? el.dataset.tipKeys
            .split('|')
            .map(combo)
            .filter((c) => c.length)
        : []
    }
  }
  return src ? parse(src) : null
}

/** Mount once. Listens on the whole document, so every title="" in the app gets the same look. */
export function GlobalTooltip() {
  const [tip, setTip] = useState<Tip | null>(null)
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const current = useRef<HTMLElement | null>(null)
  const timer = useRef(0)
  const lastShown = useRef(0)
  const shown = useRef(false)

  const hide = useCallback(() => {
    window.clearTimeout(timer.current)
    current.current = null
    shown.current = false
    setTip(null)
    setPos(null)
  }, [])

  useEffect(() => {
    const over = (e: MouseEvent) => {
      const t = e.target
      if (!(t instanceof Element)) return
      const el = t.closest<HTMLElement>('[title],[' + SRC + '],[data-tip-title]')
      if (el === current.current) return
      hide()
      if (!el) return
      const info = read(el)
      if (!info || (!info.title && !info.text)) return
      current.current = el
      // moving between neighbouring buttons shows the next hint at once
      const wait = Date.now() - lastShown.current < 300 ? 0 : DELAY
      timer.current = window.setTimeout(() => {
        if (!current.current || !current.current.isConnected) return
        lastShown.current = Date.now()
        shown.current = true
        setTip({ ...info, rect: current.current.getBoundingClientRect() })
      }, wait)
    }
    const out = (e: MouseEvent) => {
      const el = current.current
      if (el && !(e.relatedTarget instanceof Node && el.contains(e.relatedTarget))) {
        if (shown.current) lastShown.current = Date.now()
        hide()
      }
    }
    const keyOrBlur = () => hide()
    document.addEventListener('mouseover', over)
    document.addEventListener('mouseout', out)
    document.addEventListener('mousedown', keyOrBlur, true)
    document.addEventListener('keydown', keyOrBlur, true)
    document.addEventListener('scroll', keyOrBlur, true)
    window.addEventListener('blur', keyOrBlur)
    return () => {
      document.removeEventListener('mouseover', over)
      document.removeEventListener('mouseout', out)
      document.removeEventListener('mousedown', keyOrBlur, true)
      document.removeEventListener('keydown', keyOrBlur, true)
      document.removeEventListener('scroll', keyOrBlur, true)
      window.removeEventListener('blur', keyOrBlur)
      window.clearTimeout(timer.current)
    }
  }, [hide])

  // place under the element (above when there is no room), clamped inside the window
  useLayoutEffect(() => {
    if (!tip || !boxRef.current) return
    const b = boxRef.current.getBoundingClientRect()
    const r = tip.rect
    let x = r.left + r.width / 2 - b.width / 2
    x = Math.max(8, Math.min(x, window.innerWidth - b.width - 8))
    let y = r.bottom + GAP
    if (y + b.height > window.innerHeight - 8) y = Math.max(8, r.top - GAP - b.height)
    setPos({ x, y })
  }, [tip])

  if (!tip) return null
  return createPortal(
    <div
      ref={boxRef}
      role="tooltip"
      className="menu-pop pointer-events-none fixed z-[var(--z-tooltip)] flex max-w-[280px] flex-col gap-1.5 rounded-lg border border-border2 bg-raised px-2.5 py-1.5 text-[11px] leading-4 text-fg shadow-xl"
      style={{ left: pos?.x ?? 0, top: pos?.y ?? 0, visibility: pos ? 'visible' : 'hidden' }}
    >
      <div className="flex min-w-0 flex-col gap-1">
        {tip.title && <span className="font-semibold text-strong">{tip.title}</span>}
        {tip.text && <span className="text-muted">{tip.text}</span>}
      </div>
      {tip.keys.length > 0 && (
        <div className="flex flex-col items-start gap-1">
          {tip.keys.map((c, i) => (
            <span key={i} className="flex items-center gap-0.5">
              {c.map((k, j) => (
                <kbd
                  key={j}
                  className="rounded-sm border border-border2 bg-bg px-1 font-mono text-[10px] leading-4 text-fg2"
                >
                  {k}
                </kbd>
              ))}
            </span>
          ))}
        </div>
      )}
    </div>,
    document.body
  )
}

interface TooltipProps {
  title: string
  text?: string
  // e.g. 'Ctrl+Z'; several shortcuts separated by '|', e.g. 'Ctrl+Enter|Ctrl+S' (one per line)
  shortcut?: string
  children: ReactNode
  className?: string
}

/** Wrapper form: same single tooltip, for hints that need an explanation line or a shortcut. */
export function Tooltip({ title, text, shortcut, children, className = '' }: TooltipProps) {
  return (
    <span
      className={'inline-flex ' + className}
      data-tip-title={title}
      data-tip-text={text}
      data-tip-keys={shortcut}
    >
      {children}
    </span>
  )
}
