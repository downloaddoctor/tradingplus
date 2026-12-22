import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { diagnose } from '../script/scriptDiagnostics'
import { explainDiagnostic } from '../script/explainDiagnostic'
import type { Diagnostic } from '../script/scriptDiagnostics'
import { completionsFor, signatureAt, userSymbols, wordBefore } from '../script/completions'
import type { Completion, Signature } from '../script/completions'
import { editorKey } from '../script/editorKeys'
import { EditorHighlight } from './EditorHighlight'
import { MENU_PANEL } from './Popup'
import { useStore } from '../state/store'

interface ScriptEditorProps {
  value: string
  onChange: (v: string) => void
  onRun: () => void
}

const LINE_H = 20
const PAD = 12

interface Popup {
  items: Completion[]
  index: number
  start: number
  line: number
  col: number
}

function countLines(s: string): number {
  let n = 1
  let i = s.indexOf('\n')
  while (i >= 0) {
    n++
    i = s.indexOf('\n', i + 1)
  }
  return n
}

interface GutterProps {
  count: number
  diagLine: number
  top: number
  height: number
  width: number
}

/** Line-number gutter; renders only the visible rows. */
const Gutter = memo(function Gutter({ count, diagLine, top, height, width }: GutterProps) {
  const first = Math.max(0, Math.floor((top - PAD) / LINE_H) - 2)
  const last = Math.min(count, Math.ceil((top + height - PAD) / LINE_H) + 2)
  const rows = []
  for (let i = first; i < last; i++) {
    const bad = diagLine === i + 1
    rows.push(
      <div
        key={i}
        className={'pr-2' + (bad ? ' font-bold text-down' : '')}
        style={{ height: LINE_H }}
      >
        {bad ? '●' : i + 1}
      </div>
    )
  }
  return (
    <div
      className="pointer-events-none shrink-0 select-none overflow-hidden border-r border-border bg-bg text-right font-editor text-xs text-muted"
      style={{ width, paddingTop: PAD, lineHeight: LINE_H + 'px' }}
      aria-hidden="true"
    >
      <div style={{ transform: `translateY(${-top + first * LINE_H}px)` }}>{rows}</div>
    </div>
  )
})

/** Plain-textarea editor with line numbers, inline error marker and autocomplete (no external deps). */
export function ScriptEditor({ value, onChange, onRun }: ScriptEditorProps) {
  const [diag, setDiag] = useState<Diagnostic | null>(null)
  const [scroll, setScroll] = useState({ top: 0, left: 0 })
  const [viewH, setViewH] = useState(800)
  const [viewW, setViewW] = useState(600)
  const [popup, setPopup] = useState<Popup | null>(null)
  const [sig, setSig] = useState<(Signature & { line: number; col: number }) | null>(null)
  const [charW, setCharW] = useState(7.2)
  const taRef = useRef<HTMLTextAreaElement>(null)
  const probeRef = useRef<HTMLSpanElement>(null)
  const symsRef = useRef<Completion[]>([])
  const valueRef = useRef(value)
  valueRef.current = value

  // User symbols refresh quickly so new names are suggested right away; the scan is cheap regexes.
  useEffect(() => {
    const t = window.setTimeout(() => {
      symsRef.current = userSymbols(value)
    }, 1e3)
    return () => window.clearTimeout(t)
  }, [value])

  // Diagnostics are refreshed after typing pauses, in idle time.
  useEffect(() => {
    let idle = 0
    const t = window.setTimeout(() => {
      const run = () => {
        setDiag(diagnose(value))
      }
      const ric = (window as unknown as { requestIdleCallback?: (cb: () => void) => number })
        .requestIdleCallback
      if (ric) idle = ric(run)
      else run()
    }, 300)
    return () => {
      window.clearTimeout(t)
      const cic = (window as unknown as { cancelIdleCallback?: (h: number) => void })
        .cancelIdleCallback
      if (idle && cic) cic(idle)
    }
  }, [value])

  const editorFontId = useStore((s) => s.editorFontId)
  // Re-measure the character width whenever the editor font changes (and once the face has loaded).
  useEffect(() => {
    const measure = () => {
      const el = probeRef.current
      if (el && el.offsetWidth > 0) setCharW(el.getBoundingClientRect().width / 10)
    }
    measure()
    let live = true
    if (document.fonts) {
      document.fonts.ready.then(() => live && measure()).catch(() => {})
      const t = window.setTimeout(measure, 600)
      return () => {
        live = false
        window.clearTimeout(t)
      }
    }
  }, [editorFontId])

  useEffect(() => {
    const ta = taRef.current
    if (!ta || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => {
      const h = ta.clientHeight
      const w = ta.clientWidth
      if (w > 0) setViewW((p) => (p === w ? p : w))
      if (h > 0) setViewH((p) => (p === h ? p : h))
    })
    ro.observe(ta)
    return () => ro.disconnect()
  }, [])

  const lineCount = useMemo(() => countLines(value), [value])
  // Compact VS Code-style gutter: at least 3 digit-widths, plus a small side padding.
  const gutterW = Math.ceil(Math.max(3, String(lineCount).length) * charW) + 18

  const goToError = () => {
    const ta = taRef.current
    if (!ta || !diag) return
    const lines = value.split('\n')
    let idx = 0
    for (let i = 0; i < diag.line - 1; i++) idx += lines[i].length + 1
    idx += diag.col - 1
    ta.focus()
    ta.setSelectionRange(idx, idx)
    ta.scrollTop = Math.max(0, (diag.line - 3) * LINE_H)
  }

  // Signature help: shows the enclosing call's arguments with the active one bold.
  const updateSig = (text: string, caret: number) => {
    const s = signatureAt(text, caret, symsRef.current)
    if (!s) {
      setSig((prev) => (prev ? null : prev))
      return
    }
    // Anchor at the start of the word being typed (the current argument), so the hint sits where the user is writing.
    const anchor = wordBefore(text, caret).start
    const before = text.slice(0, anchor)
    const line = before.split('\n').length - 1
    const col = anchor - (before.lastIndexOf('\n') + 1)
    setSig((prev) =>
      prev && prev.name === s.name && prev.arg === s.arg && prev.line === line && prev.col === col
        ? prev
        : { ...s, line, col }
    )
  }

  const updatePopup = (text: string, caret: number) => {
    const { start, word } = wordBefore(text, caret)
    if (word === '') {
      setPopup((p) => (p ? null : p))
      return
    }
    // Only the caret line is needed for the comment/string checks.
    const ls = text.lastIndexOf('\n', caret - 1) + 1
    const lineText = text.slice(ls, caret)
    const quotes = lineText.split("'").length - 1
    if (lineText.includes('//') || quotes % 2 === 1 || /^\d/.test(word)) {
      setPopup((p) => (p ? null : p))
      return
    }
    const items = completionsFor(word, '', symsRef.current)
    if (items.length === 0) {
      setPopup((p) => (p ? null : p))
      return
    }
    let line = 0
    for (let i = text.indexOf('\n'); i >= 0 && i < caret; i = text.indexOf('\n', i + 1)) line++
    const col = caret - ls
    setPopup({ items, index: 0, start, line, col })
  }

  const accept = (item: Completion) => {
    const ta = taRef.current
    if (!ta || !popup) return
    const caret = ta.selectionStart
    const hasParen = value[caret] === '('
    const insert = item.label + (item.kind === 'function' && !hasParen ? '(' : '')
    const next = value.slice(0, popup.start) + insert + value.slice(caret)
    onChange(next)
    setPopup(null)
    const pos = popup.start + insert.length
    updateSig(next, pos)
    requestAnimationFrame(() => {
      ta.focus()
      ta.setSelectionRange(pos, pos)
    })
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative flex min-h-0 flex-1 bg-bg">
        <span
          ref={probeRef}
          className="pointer-events-none invisible absolute font-editor text-xs"
          aria-hidden="true"
        >
          0000000000
        </span>
        <Gutter
          count={lineCount}
          diagLine={diag ? diag.line : 0}
          top={scroll.top}
          height={viewH}
          width={gutterW}
        />
        <div className="relative min-w-0 flex-1">
          {diag && (
            <div
              className="pointer-events-none absolute left-0 right-0 border-b border-down bg-down/10"
              style={{
                top: PAD + (diag.line - 1) * LINE_H - scroll.top,
                height: LINE_H
              }}
              aria-hidden="true"
            />
          )}
          <EditorHighlight
            value={value}
            top={scroll.top}
            left={scroll.left}
            height={viewH}
            lineH={LINE_H}
            pad={PAD}
          />
          <textarea
            ref={taRef}
            value={value}
            onChange={(e) => {
              const t = e.target
              onChange(t.value)
              updatePopup(t.value, t.selectionStart)
              updateSig(t.value, t.selectionStart)
            }}
            onKeyUp={(e) => {
              if (
                e.key === 'ArrowLeft' ||
                e.key === 'ArrowRight' ||
                e.key === 'Home' ||
                e.key === 'End'
              )
                setPopup((p) => (p ? null : p))
              if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End')
                updateSig(e.currentTarget.value, e.currentTarget.selectionStart)
            }}
            onScroll={(e) => {
              const t = e.currentTarget.scrollTop
              const l = e.currentTarget.scrollLeft
              setScroll((p) => (p.top === t && p.left === l ? p : { top: t, left: l }))
            }}
            onBlur={() => {
              setPopup(null)
              setSig(null)
            }}
            onClick={(e) => {
              setPopup(null)
              updateSig(e.currentTarget.value, e.currentTarget.selectionStart)
            }}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && (e.key === 'Enter' || e.key.toLowerCase() === 's')) {
                e.preventDefault()
                setPopup(null)
                onRun()
                return
              }
              const popupKey = ['ArrowDown', 'ArrowUp', 'Tab', 'Enter', 'Escape'].includes(e.key)
              if (!(popup && popupKey) && editorKey(e, e.currentTarget)) {
                setPopup(null)
                setSig(null)
                return
              }
              if (!popup) return
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setPopup({ ...popup, index: (popup.index + 1) % popup.items.length })
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setPopup({
                  ...popup,
                  index: (popup.index - 1 + popup.items.length) % popup.items.length
                })
              } else if (e.key === 'Tab' || e.key === 'Enter') {
                e.preventDefault()
                accept(popup.items[popup.index])
              } else if (e.key === 'Escape') {
                e.preventDefault()
                setPopup(null)
              }
            }}
            spellCheck={false}
            wrap="off"
            aria-label="PlusScript editor"
            aria-autocomplete="list"
            className="absolute inset-0 h-full w-full resize-none bg-transparent font-editor text-xs text-transparent outline-none selection:bg-accent/40"
            style={{
              padding: PAD,
              lineHeight: LINE_H + 'px',
              caretColor: 'var(--color-fg)',
              tabSize: 2
            }}
          />
          {sig && (
            <div
              className="pointer-events-none absolute z-[var(--z-overlay)] w-max overflow-hidden text-ellipsis whitespace-nowrap rounded-md border border-border bg-bg px-2 py-0.5 font-mono text-[11px] text-fg2 shadow-lg"
              style={{
                left: (() => {
                  const ai = Math.max(0, Math.min(sig.arg, sig.params.length - 1))
                  let off = sig.name.length + 1
                  for (let k = 0; k < ai; k++) off += sig.params[k].length + 2
                  const want = PAD + sig.col * charW - scroll.left - (off * charW + 9)
                  const total =
                    (sig.name.length + 2 + sig.params.join(', ').length + sig.ret.length) * charW +
                    18
                  return Math.max(0, Math.min(want, viewW - 8 - total))
                })(),
                maxWidth: Math.max(120, viewW - 8),
                top: Math.max(0, PAD + sig.line * LINE_H - scroll.top - 24)
              }}
            >
              <span className="text-syn-fn">{sig.name}</span>(
              {sig.params.map((pm, i) => {
                const last = sig.params.length - 1
                const active = i === sig.arg || (i === last && sig.arg > last && pm.includes('...'))
                return (
                  <span key={i}>
                    <span className={active ? 'font-bold text-strong underline' : undefined}>
                      {pm}
                    </span>
                    {i < last ? ', ' : ''}
                  </span>
                )
              })}
              ){sig.ret ? ' ' + sig.ret : ''}
            </div>
          )}
          {popup && (
            <div
              role="listbox"
              className={
                'absolute z-[var(--z-overlay)] w-max min-w-[14rem] max-w-[90vw] font-mono text-[11px] ' +
                MENU_PANEL
              }
              style={{
                left: Math.max(0, Math.min(PAD + popup.col * charW - scroll.left, viewW - 260)),
                top: (() => {
                  const below = PAD + (popup.line + 1) * LINE_H - scroll.top
                  const h = popup.items.length * 22 + 10
                  return below + h > viewH && below - LINE_H - h >= 0 ? below - LINE_H - h : below
                })()
              }}
            >
              {popup.items.map((it, i) => (
                <div
                  key={it.label + it.kind}
                  role="option"
                  aria-selected={i === popup.index}
                  onMouseDown={(e) => {
                    e.preventDefault()
                    accept(it)
                  }}
                  className={
                    'flex items-center gap-2 rounded-md px-2 py-0.5 ' +
                    (i === popup.index ? 'bg-accent/20 text-strong' : 'text-fg')
                  }
                >
                  <span className="w-3 shrink-0 text-center text-[9px] opacity-70">
                    {it.kind === 'function'
                      ? 'ƒ'
                      : it.kind === 'keyword'
                        ? 'k'
                        : it.kind === 'const'
                          ? 'c'
                          : 'v'}
                  </span>
                  <span className="whitespace-nowrap">{it.label}</span>
                  {it.detail && (
                    <span className="ml-auto whitespace-nowrap pl-3 text-[10px] opacity-70">
                      {it.detail}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      {diag && (
        <button
          type="button"
          onClick={goToError}
          title="Jump to error"
          className="flex items-center gap-2 border-t border-border bg-down/10 px-2 py-1 text-left font-mono text-[11px] text-down hover:bg-down/20"
        >
          <span className="shrink-0">
            {diag.line}:{diag.col}
          </span>
          <span className="truncate">{diag.message}</span>
          {explainDiagnostic(diag.message) && (
            <span className="truncate text-fg" title={explainDiagnostic(diag.message) ?? ''}>
              {explainDiagnostic(diag.message)}
            </span>
          )}
        </button>
      )}
    </div>
  )
}
