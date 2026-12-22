import { loadKv, saveKv } from '../data/storage'

export interface ScriptVersion {
  id: string
  scriptId?: string
  time: number
  title: string
  source: string
}

const KEY = 'scriptVersions'
const MAX_VERSIONS = 50

export async function loadAllVersions(): Promise<ScriptVersion[]> {
  const v = await loadKv<unknown>(KEY, [])
  return Array.isArray(v) ? (v as ScriptVersion[]) : []
}

/** Adds versions not already stored (newest first, MAX_VERSIONS per script); returns how many were kept. */
export async function importVersions(incoming: ScriptVersion[]): Promise<number> {
  const all = await loadAllVersions()
  const key = (v: ScriptVersion) => v.scriptId + '|' + v.id
  const have = new Set(all.map(key))
  const fresh = new Set(incoming.filter((v) => !have.has(key(v))))
  const counts = new Map<string | undefined, number>()
  const next = [...all, ...fresh]
    .sort((a, b) => b.time - a.time)
    .filter((v) => {
      const n = (counts.get(v.scriptId) ?? 0) + 1
      counts.set(v.scriptId, n)
      return n <= MAX_VERSIONS
    })
  await saveKv(KEY, next)
  return next.filter((v) => fresh.has(v)).length
}

/** Versions of one script (newest first). Entries saved before per-script history have no scriptId and are not listed. */
export async function loadVersions(scriptId: string): Promise<ScriptVersion[]> {
  return (await loadAllVersions()).filter((v) => v.scriptId === scriptId)
}

/** Appends a version to one script's history unless its source equals that script's newest; keeps the latest MAX_VERSIONS per script. */
export async function addVersion(
  scriptId: string,
  title: string,
  source: string
): Promise<ScriptVersion[]> {
  const all = await loadAllVersions()
  const own = all.filter((v) => v.scriptId === scriptId)
  if (own.length > 0 && own[0].source === source) return own
  const entry: ScriptVersion = {
    id: 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
    scriptId,
    time: Date.now(),
    title,
    source
  }
  const ownNext = [entry, ...own].slice(0, MAX_VERSIONS)
  await saveKv(KEY, [...ownNext, ...all.filter((v) => v.scriptId !== scriptId)])
  return ownNext
}

export async function deleteVersion(scriptId: string, id: string): Promise<ScriptVersion[]> {
  const all = (await loadAllVersions()).filter((v) => v.id !== id)
  await saveKv(KEY, all)
  return all.filter((v) => v.scriptId === scriptId)
}

/** Drops a script's whole history (called when the script is removed from the chart). */
export async function deleteScriptVersions(scriptId: string): Promise<void> {
  await saveKv(
    KEY,
    (await loadAllVersions()).filter((v) => v.scriptId !== scriptId)
  )
}
