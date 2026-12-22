import type { Bar } from './types'

export type ImportMode = 'replace' | 'append' | 'merge'

// replace: incoming only. append: keep existing, add incoming bars newer than the last existing bar.
// merge: union by timestamp, incoming wins on equal times.
export function mergeBars(existing: Bar[], incoming: Bar[], mode: ImportMode): Bar[] {
  if (mode === 'replace' || existing.length === 0) return incoming
  if (mode === 'append') {
    const last = existing[existing.length - 1].time
    return existing.concat(incoming.filter((b) => b.time > last))
  }
  const inc = incoming.slice().sort((a, b) => a.time - b.time)
  const out: Bar[] = []
  let i = 0
  let j = 0
  while (i < existing.length || j < inc.length) {
    if (j >= inc.length || (i < existing.length && existing[i].time < inc[j].time)) {
      out.push(existing[i++])
    } else if (i >= existing.length || inc[j].time < existing[i].time) {
      out.push(inc[j++])
    } else {
      i++
    }
  }
  return out
}
