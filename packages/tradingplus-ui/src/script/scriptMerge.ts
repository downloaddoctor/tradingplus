import type { ScriptDef } from '../state/store'
import type { ScriptVersion } from '../state/scriptHistory'

export interface ScriptBundle {
  scripts: ScriptDef[]
  versions: ScriptVersion[]
}

const isDef = (s: unknown): s is ScriptDef => {
  const o = s as Partial<ScriptDef> | null
  return (
    !!o && typeof o.id === 'string' && typeof o.title === 'string' && typeof o.source === 'string'
  )
}

const isVersion = (v: unknown): v is ScriptVersion => {
  if (!isDef(v)) return false
  const o = v as ScriptDef & { time?: unknown; scriptId?: unknown }
  return typeof o.time === 'number' && typeof o.scriptId === 'string'
}

/** Reads an exported file, or the pre-rename console backup ({versions, local}). */
export function parseBundle(text: string): ScriptBundle {
  const data = JSON.parse(text)
  const local = data?.local
  const lib = local
    ? JSON.parse(local['opcharts.scriptLib'] ?? local['tradingplus.scriptLib'] ?? '[]')
    : data?.scripts
  const scripts: ScriptDef[] = (Array.isArray(lib) ? lib : []).filter(isDef)
  const versions: ScriptVersion[] = (Array.isArray(data?.versions) ? data.versions : []).filter(
    isVersion
  )
  // versions are only listed under a library script: rebuild a missing one from its newest version
  for (const v of [...versions].sort((a, b) => b.time - a.time)) {
    if (!scripts.some((s) => s.id === v.scriptId)) {
      scripts.push({ id: v.scriptId ?? '', title: v.title, source: v.source })
    }
  }
  if (scripts.length === 0) throw new Error('no scripts found in this file')
  return { scripts, versions }
}

/** Never overwrites: identical scripts are reused, a clashing id with different code gets a new id. */
export function mergeBundle(
  current: ScriptDef[],
  incoming: ScriptBundle
): { added: ScriptDef[]; versions: ScriptVersion[]; ids: Map<string, string> } {
  const all = [...current]
  const added: ScriptDef[] = []
  const ids = new Map<string, string>()
  for (const s of incoming.scripts) {
    const same = all.find((x) => x.title === s.title && x.source === s.source)
    if (same) {
      ids.set(s.id, same.id)
      continue
    }
    let id = s.id
    for (let n = 2; all.some((x) => x.id === id); n++) id = s.id + '-' + n
    const def = { id, title: s.title, source: s.source }
    all.push(def)
    added.push(def)
    ids.set(s.id, id)
  }
  const versions = incoming.versions.map((v) => ({
    ...v,
    scriptId: ids.get(v.scriptId ?? '') ?? v.scriptId
  }))
  return { added, versions, ids }
}
