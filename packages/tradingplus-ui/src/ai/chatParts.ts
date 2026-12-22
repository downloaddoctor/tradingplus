const FENCE = String.fromCharCode(96).repeat(3)
const OPEN = '<think>'
const CLOSE = '</think>'

export interface Part {
  kind: 'text' | 'think' | 'code'
  text: string
  lang?: string
  /** true while the block is still being streamed (no closing marker yet) */
  open: boolean
}

/** Splits a (possibly still streaming) model reply into text, think and fenced code parts. */
export function parseParts(raw: string): Part[] {
  const parts: Part[] = []
  const text = (t: string) => {
    if (t.trim()) parts.push({ kind: 'text', text: t.trim(), open: false })
  }
  let rest = raw
  while (rest.length) {
    const t = rest.indexOf(OPEN)
    const c = rest.indexOf(FENCE)
    if (t < 0 && c < 0) {
      text(rest)
      break
    }
    if (t >= 0 && (c < 0 || t < c)) {
      text(rest.slice(0, t))
      const after = rest.slice(t + OPEN.length)
      const e = after.indexOf(CLOSE)
      if (e < 0) {
        parts.push({ kind: 'think', text: after.trim(), open: true })
        break
      }
      if (after.slice(0, e).trim()) {
        parts.push({ kind: 'think', text: after.slice(0, e).trim(), open: false })
      }
      rest = after.slice(e + CLOSE.length)
      continue
    }
    text(rest.slice(0, c))
    const after = rest.slice(c + FENCE.length)
    const nl = after.indexOf('\n')
    if (nl < 0) {
      parts.push({ kind: 'code', text: '', lang: after.trim(), open: true })
      break
    }
    const lang = after.slice(0, nl).trim()
    const body = after.slice(nl + 1)
    const e = body.indexOf(FENCE)
    if (e < 0) {
      parts.push({ kind: 'code', text: body, lang, open: true })
      break
    }
    parts.push({ kind: 'code', text: body.slice(0, e).trimEnd(), lang, open: false })
    rest = body.slice(e + FENCE.length)
  }
  return parts
}

/** The reply without its think blocks (what is sent back to the model as history). */
export function stripThink(raw: string): string {
  let out = ''
  let rest = raw
  while (rest.length) {
    const t = rest.indexOf(OPEN)
    if (t < 0) {
      out += rest
      break
    }
    out += rest.slice(0, t)
    const e = rest.indexOf(CLOSE, t)
    if (e < 0) break
    rest = rest.slice(e + CLOSE.length)
  }
  return out.trim()
}
