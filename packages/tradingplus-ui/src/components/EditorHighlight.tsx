import { memo, useMemo } from 'react'
import { BoundedMap } from '@tradingplus/data-adapters'

const KEYWORDS = new Set([
  'var',
  'for',
  'to',
  'by',
  'if',
  'else',
  'while',
  'break',
  'continue',
  'and',
  'or',
  'not',
  'fn',
  'return',
  'type',
  'enum',
  'switch'
])
const LITERALS = new Set(['true', 'false', 'na'])

const C_KW = 'var(--color-syn-kw)'
const C_FN = 'var(--color-syn-fn)'
const C_NUM = 'var(--color-syn-num)'
const C_STR = 'var(--color-syn-str)'
const C_COM = 'var(--color-syn-com)'
const C_LIT = 'var(--color-syn-lit)'
const C_CONST = 'var(--color-syn-const)'

interface Tok {
  t: string
  c?: string
}

const RE =
  /(\/\*)|(\/\/.*)|('(?:[^'\x5c]|\x5c.)*'?|"(?:[^"\x5c]|\x5c.)*"?)|(#[0-9a-fA-F]{6,8}\b)|(\b\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?\b)|([A-Za-z_][\w.]*)|([^\w'"#/]+|.)/g

const cache = new BoundedMap<string, { toks: Tok[]; open: boolean }>(4000)

function tokenize(line: string, inComment: boolean): { toks: Tok[]; open: boolean } {
  const key = (inComment ? '1' : '0') + line
  const hit = cache.get(key)
  if (hit) return hit
  const toks: Tok[] = []
  let pos = 0
  let open = inComment
  while (pos < line.length) {
    if (open) {
      const i = line.indexOf('*/', pos)
      const end = i < 0 ? line.length : i + 2
      toks.push({ t: line.slice(pos, end), c: C_COM })
      pos = end
      if (i >= 0) open = false
      continue
    }
    RE.lastIndex = pos
    const m = RE.exec(line)
    if (!m) {
      toks.push({ t: line.slice(pos) })
      break
    }
    pos = m.index + m[0].length
    if (m[1]) {
      open = true
      const i = line.indexOf('*/', m.index + 2)
      const end = i < 0 ? line.length : i + 2
      toks.push({ t: line.slice(m.index, end), c: C_COM })
      pos = end
      if (i >= 0) open = false
    } else if (m[2]) toks.push({ t: m[0], c: C_COM })
    else if (m[3]) toks.push({ t: m[0], c: C_STR })
    else if (m[4]) toks.push({ t: m[0], c: C_STR })
    else if (m[5]) toks.push({ t: m[0], c: C_NUM })
    else if (m[6]) {
      const w = m[6]
      let c: string | undefined
      if (KEYWORDS.has(w)) c = C_KW
      else if (LITERALS.has(w)) c = C_LIT
      else if (line[pos] === '(') c = C_FN
      else if (
        w.includes('.') &&
        /^(color|plot|size|location|barstate|strategy|display|extend|xloc|yloc|line|label|shape|text|alert)\./.test(
          w
        )
      )
        c = C_CONST
      toks.push({ t: w, c })
    } else toks.push({ t: m[0] })
  }
  const res = { toks, open }
  cache.set(key, res)
  return res
}

/** Block-comment state at the start of each line; only lines that mention a comment marker are tokenized. */
function lineStates(lines: string[]): boolean[] {
  const st = new Array<boolean>(lines.length)
  let open = false
  for (let i = 0; i < lines.length; i++) {
    st[i] = open
    const l = lines[i]
    if (open || l.includes('/*')) open = tokenize(l, open).open
  }
  return st
}

interface Props {
  value: string
  top: number
  left: number
  height: number
  lineH: number
  pad: number
}

/** Syntax colouring layer under a transparent textarea. Renders only the visible lines (virtualised) and caches tokens per line. */
export const EditorHighlight = memo(function EditorHighlight({
  value,
  top,
  left,
  height,
  lineH,
  pad
}: Props) {
  const lines = useMemo(() => value.split('\n'), [value])
  const states = useMemo(() => lineStates(lines), [lines])
  const first = Math.max(0, Math.floor((top - pad) / lineH) - 2)
  const last = Math.min(lines.length, Math.ceil((top + height - pad) / lineH) + 2)
  const rows = []
  for (let i = first; i < last; i++) {
    const { toks } = tokenize(lines[i], states[i])
    rows.push(
      <div key={i} style={{ height: lineH }}>
        {toks.map((k, j) => (
          <span key={j} style={k.c ? { color: k.c } : undefined}>
            {k.t}
          </span>
        ))}
      </div>
    )
  }
  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-hidden font-editor text-xs text-fg"
      style={{ lineHeight: lineH + 'px', tabSize: 2 }}
      aria-hidden="true"
    >
      <div
        className="whitespace-pre"
        style={{
          transform: `translate(${-left + pad}px, ${-top + pad + first * lineH}px)`,
          width: 'max-content'
        }}
      >
        {rows}
      </div>
    </div>
  )
})
