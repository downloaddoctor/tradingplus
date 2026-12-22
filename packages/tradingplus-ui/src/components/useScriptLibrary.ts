import { useEffect, useRef, useState } from 'react'
import { useStore } from '../state/store'
import { loadAllVersions } from '../state/scriptHistory'
import { local } from '../data'
import { exportScripts, importScripts } from '../script/scriptTransfer'

// Script library state of the console: Scripts dropdown, delete confirmation, version counts, new/open script,
// import/export reporting and the output-pane visibility toggle (persisted in kv 'consoleOutputHidden').
export function useScriptLibrary(appendConsole: (line: string) => void) {
  const [scriptsOpen, setScriptsOpen] = useState(false)
  // id of the library script awaiting delete confirmation
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  // saved version count per script id, refreshed each time the Scripts dropdown opens
  const [versionCounts, setVersionCounts] = useState<Record<string, number>>({})
  useEffect(() => {
    if (!scriptsOpen) return
    void loadAllVersions().then((all) => {
      const counts: Record<string, number> = {}
      for (const v of all) if (v.scriptId) counts[v.scriptId] = (counts[v.scriptId] ?? 0) + 1
      setVersionCounts(counts)
    })
  }, [scriptsOpen])
  // Output pane can be hidden entirely (editor then fills the panel); persisted.
  const [outputHidden, setOutputHidden] = useState(() => {
    return local.getBool('consoleOutputHidden', true)
  })
  const toggleOutput = () =>
    setOutputHidden((v) => {
      local.setBool('consoleOutputHidden', !v)
      return !v
    })
  const library = useStore((s) => s.scripts)
  const sessions = useStore((s) => s.scriptIndicators)
  const linkedDef = useStore((s) => s.linkedScriptDef)
  const linkedDefExists = !!linkedDef && library.some((d) => d.id === linkedDef)
  // New script: blank editor, unlinked from any library script and session so Run creates a fresh one.
  const newScript = () => {
    const st = useStore.getState()
    st.setLinkedScriptInd(null)
    st.setLinkedScriptDef(null)
    st.setScript("//@version=6\nindicator('My script', overlay=true)\n\n")
    st.setInputDefs([])
    useStore.setState({ inputValues: {} })
    setScriptsOpen(false)
  }
  // Open an existing chart script: load its source and link so Run updates it in place.
  const openScript = (defId: string) => {
    const st = useStore.getState()
    const d = st.scripts.find((x) => x.id === defId)
    if (!d) return
    const first = st.scriptIndicators.find((i) => i.scriptId === defId && !i.versionId)
    st.setScript(d.source)
    st.setLinkedScriptDef(d.id)
    st.setLinkedScriptInd(first ? first.id : null)
    useStore.setState({ inputValues: first ? { ...first.inputs } : {} })
    setScriptsOpen(false)
  }
  const importRef = useRef<HTMLInputElement>(null)
  // Export/import report to the output pane, so reveal it.
  const report = (line: string) => {
    appendConsole(line)
    // not persisted: the saved toggle stays as the user left it
    setOutputHidden(false)
  }
  const onExport = () => {
    setScriptsOpen(false)
    exportScripts().then(
      (n) => report('Exported ' + n + ' scripts.'),
      (err) => report('Export failed: ' + err.message)
    )
  }
  const onImportFile = (input: HTMLInputElement) => {
    const file = input.files?.[0]
    // reset so picking the same file again fires change
    input.value = ''
    if (!file) return
    setScriptsOpen(false)
    importScripts(file).then(report, (err) => report('Import failed: ' + err.message))
  }
  return {
    scriptsOpen,
    setScriptsOpen,
    confirmDelete,
    setConfirmDelete,
    versionCounts,
    outputHidden,
    toggleOutput,
    library,
    sessions,
    linkedDef,
    linkedDefExists,
    newScript,
    openScript,
    importRef,
    onExport,
    onImportFile
  }
}
