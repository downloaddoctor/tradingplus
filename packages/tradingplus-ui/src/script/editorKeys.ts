import type { KeyboardEvent as ReactKeyboardEvent } from 'react'

const IND = '  '
const OPEN: Record<string, string> = { '(': ')', '[': ']', '{': '}', "'": "'", '"': '"' }
const CLOSERS = new Set([')', ']', '}', "'", '"'])

interface Edit {
  from: number
  to: number
  text: string
  selStart: number
  selEnd: number
}
interface SelOnly {
  sel: [number, number]
}
type Result = Edit | SelOnly | null

const ls = (t: string, i: number): number => (i <= 0 ? 0 : t.lastIndexOf('\n', i - 1) + 1)
const le = (t: string, i: number): number => {
  const n = t.indexOf('\n', i)
  return n < 0 ? t.length : n
}
const isWord = (c: string | undefined): boolean => c !== undefined && /\w/.test(c)

function block(t: string, s: number, e: number): { a: number; b: number } {
  const end = e > s && t[e - 1] === '\n' ? e - 1 : e
  return { a: ls(t, s), b: le(t, end) }
}

/** Rewrites every line of the selected block; deltas[i] = length change of line i. */
function mapLines(
  t: string,
  s: number,
  e: number,
  fn: (line: string, all: string[]) => string
): Result {
  const { a, b } = block(t, s, e)
  const lines = t.slice(a, b).split('\n')
  const out = lines.map((l) => fn(l, lines))
  const deltas = out.map((l, i) => l.length - lines[i].length)
  const total = deltas.reduce((x, y) => x + y, 0)
  const selStart = Math.max(a, s + deltas[0])
  const selEnd = Math.max(selStart, e + total)
  return { from: a, to: b, text: out.join('\n'), selStart, selEnd }
}

function toggleComment(t: string, s: number, e: number): Result {
  return mapLines(t, s, e, (line, all) => {
    const nonEmpty = all.filter((l) => l.trim() !== '')
    const allCommented = nonEmpty.length > 0 && nonEmpty.every((l) => /^\s*\/\//.test(l))
    if (allCommented) return line.replace(/^(\s*)\/\/ ?/, '$1')
    if (line.trim() === '') return line
    const mi = Math.min(...nonEmpty.map((l) => (/^\s*/.exec(l)?.[0] ?? '').length))
    return line.slice(0, mi) + '// ' + line.slice(mi)
  })
}

const indent = (t: string, s: number, e: number): Result =>
  mapLines(t, s, e, (l) => (l === '' ? l : IND + l))
const outdent = (t: string, s: number, e: number): Result =>
  mapLines(t, s, e, (l) => l.replace(/^(?: {1,2}|\t)/, ''))

function moveLines(t: string, s: number, e: number, up: boolean): Result {
  const { a, b } = block(t, s, e)
  const blk = t.slice(a, b)
  if (up) {
    if (a === 0) return null
    const ps = ls(t, a - 1)
    const prev = t.slice(ps, a - 1)
    const sh = prev.length + 1
    return { from: ps, to: b, text: blk + '\n' + prev, selStart: s - sh, selEnd: e - sh }
  }
  if (b >= t.length) return null
  const ne = le(t, b + 1)
  const next = t.slice(b + 1, ne)
  const sh = next.length + 1
  return { from: a, to: ne, text: next + '\n' + blk, selStart: s + sh, selEnd: e + sh }
}

function copyLines(t: string, s: number, e: number, up: boolean): Result {
  const { a, b } = block(t, s, e)
  const blk = t.slice(a, b)
  if (up) return { from: a, to: a, text: blk + '\n', selStart: s, selEnd: e }
  const sh = blk.length + 1
  return { from: b, to: b, text: '\n' + blk, selStart: s + sh, selEnd: e + sh }
}

function deleteLines(t: string, s: number, e: number): Result {
  const { a, b } = block(t, s, e)
  if (b < t.length) return { from: a, to: b + 1, text: '', selStart: a, selEnd: a }
  const from = a > 0 ? a - 1 : a
  return {
    from,
    to: b,
    text: '',
    selStart: from < a ? ls(t, from) : a,
    selEnd: from < a ? ls(t, from) : a
  }
}

function enter(t: string, s: number, e: number): Result {
  const a = ls(t, s)
  const head = t.slice(a, s)
  const ind = /^[ \t]*/.exec(head)?.[0] ?? ''
  const trimmed = head.trimEnd()
  const last = trimmed[trimmed.length - 1]
  const opens = last === '{' || last === '(' || last === '['
  const next = t[e]
  const extra = opens ? IND : ''
  if (opens && next !== undefined && OPEN[last] === next) {
    const text = '\n' + ind + extra + '\n' + ind
    const pos = s + 1 + ind.length + extra.length
    return { from: s, to: e, text, selStart: pos, selEnd: pos }
  }
  const pos = s + 1 + ind.length + extra.length
  return { from: s, to: e, text: '\n' + ind + extra, selStart: pos, selEnd: pos }
}

function pairKey(t: string, s: number, e: number, key: string): Result {
  const close = OPEN[key]
  if (s !== e) {
    return {
      from: s,
      to: e,
      text: key + t.slice(s, e) + close,
      selStart: s + 1,
      selEnd: e + 1
    }
  }
  const next = t[s]
  const prev = t[s - 1]
  if (CLOSERS.has(key) && next === key) return { sel: [s + 1, s + 1] }
  if (!(key in OPEN)) return null
  const sym = key === close
  if (sym && (isWord(prev) || isWord(next))) return null
  if (next !== undefined && !/[\s)\]}]/.test(next)) return null
  return { from: s, to: s, text: key + close, selStart: s + 1, selEnd: s + 1 }
}

function selectNext(t: string, s: number, e: number): Result {
  if (s === e) {
    let a = s
    let b = e
    while (a > 0 && isWord(t[a - 1])) a--
    while (b < t.length && isWord(t[b])) b++
    return a === b ? null : { sel: [a, b] }
  }
  const needle = t.slice(s, e)
  let i = t.indexOf(needle, e)
  if (i < 0) i = t.indexOf(needle)
  return i < 0 ? null : { sel: [i, i + needle.length] }
}

function compute(t: string, s: number, e: number, k: ReactKeyboardEvent): Result | undefined {
  const mod = k.ctrlKey || k.metaKey
  const key = k.key
  if (mod && !k.altKey && (key === '/' || k.code === 'Slash')) return toggleComment(t, s, e)
  if (k.altKey && !mod && (key === 'ArrowUp' || key === 'ArrowDown')) {
    const up = key === 'ArrowUp'
    return k.shiftKey ? copyLines(t, s, e, up) : moveLines(t, s, e, up)
  }
  if (mod && k.shiftKey && key.toLowerCase() === 'k') return deleteLines(t, s, e)
  if (mod && !k.shiftKey && !k.altKey && key.toLowerCase() === 'l') {
    const { a, b } = block(t, s, e)
    return { sel: [a, Math.min(t.length, b + 1)] }
  }
  if (mod && !k.shiftKey && !k.altKey && key.toLowerCase() === 'd') return selectNext(t, s, e)
  if (mod && key === ']') return indent(t, s, e)
  if (mod && key === '[') return outdent(t, s, e)
  if (mod) return undefined
  if (k.altKey) return undefined
  if (key === 'Tab') {
    if (k.shiftKey) return outdent(t, s, e)
    if (t.slice(s, e).includes('\n')) return indent(t, s, e)
    return { from: s, to: e, text: IND, selStart: s + IND.length, selEnd: s + IND.length }
  }
  if (key === 'Enter') return enter(t, s, e)
  if (key === 'Home' && !k.shiftKey) {
    const a = ls(t, s)
    const first = a + (/^[ \t]*/.exec(t.slice(a, le(t, s)))?.[0] ?? '').length
    const p = s === first ? a : first
    return { sel: [p, p] }
  }
  if (key === 'Backspace' && s === e && s > 0) {
    const p = t[s - 1]
    if (p in OPEN && OPEN[p] === t[s]) {
      return { from: s - 1, to: s + 1, text: '', selStart: s - 1, selEnd: s - 1 }
    }
    return undefined
  }
  if (key.length === 1 && (key in OPEN || CLOSERS.has(key))) return pairKey(t, s, e, key)
  return undefined
}

function apply(ta: HTMLTextAreaElement, ed: Edit): void {
  const { from, to, text, selStart, selEnd } = ed
  ta.focus()
  ta.setSelectionRange(from, to)
  let ok: boolean
  try {
    if (text !== '') ok = document.execCommand('insertText', false, text)
    else if (from < to) ok = document.execCommand('delete')
    else ok = true
  } catch {
    ok = false
  }
  if (!ok) {
    ta.setRangeText(text, from, to, 'end')
    ta.dispatchEvent(new Event('input', { bubbles: true }))
  }
  ta.setSelectionRange(selStart, selEnd)
}

/** VS Code style editing keys for the script textarea. Returns true when the key was handled. execCommand keeps the native undo stack. */
export function editorKey(
  e: ReactKeyboardEvent<HTMLTextAreaElement>,
  ta: HTMLTextAreaElement
): boolean {
  const mod = e.ctrlKey || e.metaKey
  const s = ta.selectionStart
  const en = ta.selectionEnd
  if (mod && !e.altKey && !e.shiftKey && s === en && (e.key === 'c' || e.key === 'x')) {
    const { a, b } = block(ta.value, s, en)
    void navigator.clipboard?.writeText(ta.value.slice(a, b) + '\n')
    e.preventDefault()
    if (e.key === 'x') {
      const r = deleteLines(ta.value, s, en)
      if (r && 'from' in r) apply(ta, r)
    }
    return true
  }
  const r = compute(ta.value, s, en, e)
  if (!r) return false
  e.preventDefault()
  if ('sel' in r) ta.setSelectionRange(r.sel[0], r.sel[1])
  else apply(ta, r)
  return true
}
