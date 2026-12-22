import { useEffect, useState } from 'react'
import { deleteVersion, loadVersions } from '../state/scriptHistory'
import type { ScriptVersion } from '../state/scriptHistory'
import { Popup, PopupEmpty, PopupHeader } from './Popup'

interface ScriptHistoryProps {
  scriptId: string | null
  onAddVersion: (v: ScriptVersion) => void
  onRestore: (source: string) => void
  onClose: () => void
}

function ago(t: number): string {
  const s = Math.max(0, Math.round((Date.now() - t) / 1000))
  if (s < 60) return s + 's ago'
  if (s < 3600) return Math.round(s / 60) + 'm ago'
  if (s < 86400) return Math.round(s / 3600) + 'h ago'
  return Math.round(s / 86400) + 'd ago'
}

/** Dropdown listing saved script versions (IndexedDB); click restores into the editor. */
export function ScriptHistory({ scriptId, onAddVersion, onRestore, onClose }: ScriptHistoryProps) {
  const [list, setList] = useState<ScriptVersion[] | null>(null)
  useEffect(() => {
    let alive = true
    if (!scriptId) {
      setList([])
      return
    }
    void loadVersions(scriptId).then((v) => alive && setList(v))
    return () => {
      alive = false
    }
  }, [scriptId])
  return (
    <Popup
      onClose={onClose}
      className="end-0 top-full mt-1 w-80 !p-0 max-md:max-w-[calc(100vw-1rem)]"
    >
      <PopupHeader>
        <span>Version history</span>
        <button
          type="button"
          onClick={onClose}
          className="flex h-6 w-6 items-center justify-center rounded-lg text-fg2 hover:bg-border hover:text-strong"
          aria-label="Close history"
        >
          ✕
        </button>
      </PopupHeader>
      <div className="max-h-72 overflow-auto py-1">
        {list === null && <PopupEmpty>Loading…</PopupEmpty>}
        {list !== null && list.length === 0 && (
          <PopupEmpty>
            No versions yet for this script. A version is saved on every Run when the code changed.
          </PopupEmpty>
        )}
        {list?.map((v) => (
          <div
            key={v.id}
            className="group flex items-center gap-2 px-3 py-1.5 text-xs text-fg hover:bg-border"
          >
            <button
              type="button"
              className="flex min-w-0 flex-1 items-center gap-2 text-start"
              onClick={() => {
                onRestore(v.source)
                onClose()
              }}
              title="Restore this version into the editor"
            >
              <span className="truncate">{v.title}</span>
              <span className="ms-auto shrink-0 text-[10px] text-muted">{ago(v.time)}</span>
            </button>
            <button
              type="button"
              className="hidden shrink-0 rounded-md border border-border2 px-1.5 py-px text-[10px] text-fg hover:bg-border group-hover:block max-md:block"
              title="Run this version on the chart as a new session (the script itself is not changed)"
              onClick={() => {
                onAddVersion(v)
                onClose()
              }}
            >
              + chart
            </button>
            <button
              type="button"
              className="hidden text-muted hover:text-down group-hover:block max-md:block"
              aria-label="Delete version"
              onClick={() => void deleteVersion(scriptId ?? '', v.id).then(setList)}
            >
              ✕
            </button>
          </div>
        ))}
      </div>
    </Popup>
  )
}
