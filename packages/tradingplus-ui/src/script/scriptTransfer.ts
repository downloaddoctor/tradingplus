import { useStore } from '../state/store'
import { loadAllVersions, importVersions } from '../state/scriptHistory'
import { parseBundle, mergeBundle } from './scriptMerge'

export async function exportScripts(): Promise<number> {
  const scripts = useStore.getState().scripts
  const versions = await loadAllVersions()
  const text = JSON.stringify({ app: 'tradingplus', scripts, versions }, null, 2)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  a.download = 'tradingplus-scripts-' + new Date().toISOString().slice(0, 10) + '.json'
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  return scripts.length
}

export async function importScripts(file: File): Promise<string> {
  const bundle = parseBundle(await file.text())
  const { added, versions } = mergeBundle(useStore.getState().scripts, bundle)
  useStore.getState().addScripts(added)
  const count = await importVersions(versions)
  return 'Imported ' + added.length + ' scripts and ' + count + ' versions.'
}
