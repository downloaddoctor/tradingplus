import { check, compile, parse } from '@tradingplus/lang'

export interface Diagnostic {
  line: number
  col: number
  message: string
}

const NL = String.fromCharCode(10)
const BS = String.fromCharCode(92)
const SPECIAL = '.*+?^${}()|[]'
const IDENT = 'A-Za-z0-9_'

function posToLineCol(source: string, pos: number): { line: number; col: number } {
  const p = Math.max(0, Math.min(pos, source.length))
  const before = source.slice(0, p)
  return { line: before.split(NL).length, col: p - (before.lastIndexOf(NL) + 1) + 1 }
}

function escapeRe(s: string): string {
  return Array.from(s)
    .map((c) => (SPECIAL.includes(c) || c === BS ? BS + c : c))
    .join('')
}

/** Best-effort location for errors that carry no position (typechecker/compiler). */
function locateByName(source: string, message: string): { line: number; col: number } {
  const q = message.indexOf('"')
  const q2 = q >= 0 ? message.indexOf('"', q + 1) : -1
  let name = q >= 0 && q2 > q ? message.slice(q + 1, q2) : ''
  if (!name) {
    const p = message.indexOf('()')
    if (p > 0) name = message.slice(0, p)
  }
  if (name) {
    const re = new RegExp('(^|[^' + IDENT + '.])(' + escapeRe(name) + ')(?![' + IDENT + '])')
    const lines = source.split(NL)
    for (let i = 0; i < lines.length; i++) {
      const hit = re.exec(lines[i])
      if (hit) return { line: i + 1, col: hit.index + hit[1].length + 1 }
    }
  }
  return { line: 1, col: 1 }
}

/** Parses, type-checks and compiles the script (no execution); returns the first error or null. */
export function diagnose(source: string): Diagnostic | null {
  if (source.trim() === '') return null
  try {
    const program = parse(source)
    check(program)
    compile(program)
    return null
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err)
    const idx = raw.lastIndexOf(' at ')
    if (idx >= 0) {
      const tail = raw.slice(idx + 4)
      if (tail.length > 0 && Array.from(tail).every((c) => c >= '0' && c <= '9')) {
        const { line, col } = posToLineCol(source, Number(tail))
        return { line, col, message: raw.slice(0, idx) }
      }
    }
    const { line, col } = locateByName(source, raw)
    return { line, col, message: raw }
  }
}
