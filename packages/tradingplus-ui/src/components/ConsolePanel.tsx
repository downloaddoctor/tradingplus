import { GHOST_BTN } from './Field'
import { Popup, PopupEmpty, PopupHeader, PopupItem } from './Popup'
import { useRef, useState } from 'react'
import { useStore } from '../state/store'
import { useScriptRunner } from './useScriptRunner'
import { ConsoleSplit } from './ConsoleSplit'
import type { Bar } from '@tradingplus/chart-engine'
import { ScriptHistory } from './ScriptHistory'
import { ConfirmDialog } from './ConfirmDialog'
import { addVersion } from '../state/scriptHistory'
import { Icon } from './Icon'
import { useScriptLibrary } from './useScriptLibrary'

/**
 * PlusScript editor + execution console.
 *
 * Scripts run inside a dedicated Web Worker so long loops never block the UI
 * thread. The worker is created lazily on mount and recreated when the user
 * hits Stop (terminating the worker aborts the in-flight script).
 */
interface ConsolePanelProps {
  bars: Bar[]
}

export function ConsolePanel({ bars }: ConsolePanelProps) {
  const setScript = useStore((s) => s.setScript)
  const appendConsole = useStore((s) => s.appendConsole)
  const clearConsole = useStore((s) => s.clearConsole)
  const inputDefs = useStore((s) => s.inputDefs)
  const inputValues = useStore((s) => s.inputValues)
  const liveMode = useStore((s) => s.liveMode)
  const setLiveMode = useStore((s) => s.setLiveMode)
  const attachRef = useRef<() => void>(() => {})
  const { running, status, runScript, stopScript, hasRun } = useScriptRunner(bars, attachRef)
  const setSettingsOpen = useStore((s) => s.setSettingsOpen)

  const [historyOpen, setHistoryOpen] = useState(false)
  // Scripts dropdown, library, import/export and output toggle live in useScriptLibrary.ts
  const {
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
  } = useScriptLibrary(appendConsole)
  const linkedExists = useStore(
    (s) => !!s.linkedScriptInd && s.scriptIndicators.some((i) => i.id === s.linkedScriptInd)
  )
  // Run = add to chart: the script becomes (or updates) a chart indicator with its own
  // runner (like SMA/RSI); the console stays linked so the next Run updates it in place.
  const addToChart = () => {
    const st = useStore.getState()
    const script = st.script
    const m = /indicator\(\s*["']([^"']+)["']/.exec(script)
    const title = m ? m[1] : 'Script'
    const inputs = { ...inputValues }
    const defId = st.saveScript(linkedDefExists ? st.linkedScriptDef : null, title, script)
    st.setLinkedScriptDef(defId)
    if (linkedExists && st.linkedScriptInd) {
      st.updateScriptIndicator(st.linkedScriptInd, { title, source: script, inputs })
    } else {
      const sid = st.addScriptIndicator(title, script, inputs, defId)
      st.setLinkedScriptInd(sid)
    }
    void addVersion(defId, title, script)
    hasRun.current = false
    st.setSeries([])
    st.setDraws([])
    st.setShapes([])
    st.setFills([])
    st.setBgcolors([])
    st.setAlerts([])
    st.setHlines([])
    st.setScriptHidden(false)
  }
  attachRef.current = addToChart

  const btnClass = (disabled: boolean) =>
    'icon-btn h-6 w-6 shrink-0 ' +
    (disabled ? 'text-border2' : 'text-muted hover:bg-border hover:text-fg')

  return (
    <div className="relative flex min-h-0 flex-1 flex-col bg-bg">
      {confirmDelete && (
        <ConfirmDialog
          title="Delete script"
          message={'Delete this script and its version history? This cannot be undone.'}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => {
            const st = useStore.getState()
            const editing = st.linkedScriptDef === confirmDelete
            st.removeScript(confirmDelete)
            // keep the editor as is when another script was deleted
            if (editing) newScript()
            setConfirmDelete(null)
          }}
        />
      )}
      {/* Toolbar: run / stop / clear + execution status */}
      <div className="flex flex-wrap items-center gap-1 border-b border-border px-2 py-1 [&_img]:shrink-0">
        <div className="relative inline-flex shrink-0">
          <button
            type="button"
            onClick={runScript}
            disabled={running}
            title="Run and save script, add to chart [Ctrl + Enter] [Ctrl + S]"
            className={btnClass(running)}
          >
            <Icon name="play" rail="sm" />
          </button>
          <span className="pointer-events-none absolute bottom-0 end-0 min-w-[14px] select-none rounded-sm bg-raised/60 px-0.5 text-center font-mono text-[8px] leading-[10px] text-fg backdrop-blur-sm">
            {/^\d/.test(status)
              ? status
              : status.startsWith('err') || status === 'failed'
                ? 'err'
                : status === 'idle' || status === 'stopped'
                  ? ''
                  : '…'}
          </span>
        </div>
        <button
          type="button"
          onClick={stopScript}
          disabled={!running}
          title="Stop execution"
          className={btnClass(!running)}
        >
          <Icon name="square" rail="sm" />
        </button>
        <button
          type="button"
          onClick={clearConsole}
          disabled={running}
          title="Clear output"
          className={btnClass(running)}
        >
          <Icon name="trash-2" rail="sm" />
        </button>
        <button
          type="button"
          onClick={() => setLiveMode(!liveMode)}
          title="Re-run the script on every tick (realtime bar)"
          className={
            'icon-btn h-6 w-6 shrink-0 ' +
            (liveMode ? 'bg-accent text-on-accent' : 'text-muted hover:bg-border hover:text-fg')
          }
        >
          <Icon name="zap" rail="sm" />
        </button>
        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => {
              setHistoryOpen(false)
              setScriptsOpen((v) => !v)
            }}
            data-dd=""
            title="Open a script on the chart"
            className={'icon-btn h-6 w-6 shrink-0 text-muted hover:text-fg'}
          >
            <Icon name="folder-open" rail="sm" />
          </button>
          {scriptsOpen && (
            <Popup
              onClose={() => setScriptsOpen(false)}
              className="start-0 top-full mt-1 w-72 !p-0"
            >
              <PopupHeader>
                <span>Scripts</span>
                <button
                  type="button"
                  onClick={newScript}
                  className="flex items-center gap-1 rounded-lg bg-strong px-3 py-1 text-xs font-semibold text-bg hover:bg-fg"
                >
                  <Icon name="plus" size={12} />
                  New
                </button>
              </PopupHeader>
              <div className="max-h-60 overflow-auto p-1">
                {library.length === 0 && (
                  <PopupEmpty>No scripts yet. Run one to save it.</PopupEmpty>
                )}
                {library.map((d) => {
                  const n = sessions.filter((i) => i.scriptId === d.id).length
                  return (
                    <PopupItem
                      key={d.id}
                      active={d.id === linkedDef}
                      onClick={() => openScript(d.id)}
                      action={
                        <button
                          type="button"
                          onClick={() => {
                            setScriptsOpen(false)
                            setConfirmDelete(d.id)
                          }}
                          title="Delete script"
                          aria-label={'Delete ' + d.title}
                          className="cursor-pointer text-muted opacity-0 hover:text-down focus-visible:opacity-100 group-hover:opacity-100 max-md:opacity-100"
                        >
                          <Icon name="trash-2" size={14} />
                        </button>
                      }
                    >
                      <span className="truncate">{d.title}</span>
                      {versionCounts[d.id] > 0 && (
                        <span className="shrink-0 text-[10px] text-muted">
                          {'v' + versionCounts[d.id]}
                        </span>
                      )}
                      {n > 0 && (
                        <span className="shrink-0 text-[10px] text-muted">{n + ' on chart'}</span>
                      )}
                      {d.id === linkedDef && (
                        <span className="ms-auto rounded-md bg-strong px-1.5 py-px text-[10px] font-semibold text-bg">
                          editing
                        </span>
                      )}
                    </PopupItem>
                  )
                })}
              </div>
              <div className="flex gap-2 border-t border-border px-3 py-2 text-xs text-fg">
                <button
                  type="button"
                  onClick={() => importRef.current?.click()}
                  className={'flex-1 ' + GHOST_BTN}
                >
                  Import
                </button>
                <button
                  type="button"
                  onClick={onExport}
                  disabled={library.length === 0}
                  className={'flex-1 ' + GHOST_BTN}
                >
                  Export all
                </button>
              </div>
            </Popup>
          )}
          <input
            ref={importRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => onImportFile(e.currentTarget)}
          />
        </div>
        <button
          type="button"
          onClick={newScript}
          title="New script"
          className={'icon-btn h-6 w-6 shrink-0 text-muted hover:text-fg'}
        >
          <Icon name="plus" rail="sm" />
        </button>
        <button
          type="button"
          onClick={toggleOutput}
          title={outputHidden ? 'Show output' : 'Hide output'}
          className={
            'icon-btn h-6 w-6 shrink-0 ' +
            (outputHidden
              ? 'text-muted hover:bg-border hover:text-fg'
              : 'bg-raised text-fg hover:bg-border')
          }
        >
          <Icon name="panel-bottom" rail="sm" />
        </button>
        <div className="ms-auto flex shrink-0 items-center gap-0.5 rounded-md border border-border p-0.5 ps-0.5">
          <button
            type="button"
            onClick={() => {
              const st = useStore.getState()
              if (st.linkedScriptInd && linkedExists) st.setSindSettingsId(st.linkedScriptInd)
              else setSettingsOpen(true)
            }}
            disabled={inputDefs.length === 0 && !linkedExists}
            title="Script settings (inputs)"
            className={
              'icon-btn h-6 w-6 shrink-0 ' +
              (inputDefs.length === 0 && !linkedExists
                ? 'opacity-40'
                : 'text-muted hover:bg-border hover:text-fg')
            }
          >
            <Icon name="settings" rail="sm" />
          </button>
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => {
                setScriptsOpen(false)
                setHistoryOpen((v) => !v)
              }}
              data-dd=""
              title="Version history"
              className={'icon-btn h-6 w-6 shrink-0 text-muted hover:text-fg'}
            >
              <Icon name="history" rail="sm" />
            </button>
            {historyOpen && (
              <ScriptHistory
                scriptId={linkedDefExists ? linkedDef : null}
                onAddVersion={(v) => {
                  const st = useStore.getState()
                  const sid = st.addScriptIndicator(
                    v.title,
                    v.source,
                    {},
                    st.linkedScriptDef ?? undefined,
                    v.id
                  )
                  st.setLinkedScriptInd(sid)
                  setScript(v.source)
                }}
                onRestore={(src) => setScript(src)}
                onClose={() => setHistoryOpen(false)}
              />
            )}
          </div>
          <button
            type="button"
            disabled={!linkedDefExists}
            onClick={() => setConfirmDelete(linkedDef)}
            title="Delete this script completely"
            className={
              'icon-btn h-6 w-6 shrink-0 ' +
              (linkedDefExists ? 'text-down hover:bg-border' : 'opacity-40')
            }
          >
            <Icon name="trash-2" rail="sm" />
          </button>
        </div>
      </div>

      <ConsoleSplit outputHidden={outputHidden} onRun={runScript} />
    </div>
  )
}
