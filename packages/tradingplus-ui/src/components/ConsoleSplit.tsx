import { useEffect, useRef, useState } from 'react'
import { useStore } from '../state/store'
import { local } from '../data'
import { ScriptEditor } from './ScriptEditor'

/** Owns the script subscription so typing re-renders only the editor, not the whole console panel. */
function EditorBinding({ onRun }: { onRun: () => void }) {
  const script = useStore((s) => s.script)
  const setScript = useStore((s) => s.setScript)
  return <ScriptEditor value={script} onChange={setScript} onRun={onRun} />
}

/** Editor over output, with a draggable divider. */
export function ConsoleSplit({
  outputHidden,
  onRun
}: {
  outputHidden: boolean
  onRun: () => void
}) {
  const consoleLines = useStore((s) => s.consoleLines)
  const outputRef = useRef<HTMLDivElement>(null)
  // Keep the output pane scrolled to the newest lines.
  useEffect(() => {
    const el = outputRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [consoleLines])

  // Editor/output split: fraction of the height given to the editor (default 90% / 10%).
  const splitRef = useRef<HTMLDivElement>(null)
  const draggingRef = useRef(false)
  const [split, setSplit] = useState(() =>
    local.getNumber('consoleSplit', 0.9, (v) => v >= 0.08 && v <= 0.92)
  )
  const saveSplit = (v: number) => {
    local.setNumber('consoleSplit', v, 150)
  }
  return (
    <div ref={splitRef} className="flex min-h-0 flex-1 flex-col">
      {/* Editor (90% by default) */}
      <div
        className="flex min-h-0 flex-col"
        style={{ flex: outputHidden ? '1 1 0%' : split + ' 1 0%' }}
      >
        <EditorBinding onRun={onRun} />
      </div>

      {/* Draggable divider between editor and output (double-click resets to 90/10) */}
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize editor and output"
        title="Drag to resize (double-click to reset)"
        className={
          'h-1.5 shrink-0 cursor-row-resize touch-none border-y border-border bg-bg hover:bg-accent' +
          (outputHidden ? ' hidden' : '')
        }
        onPointerDown={(e) => {
          draggingRef.current = true
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current || !splitRef.current) return
          const r = splitRef.current.getBoundingClientRect()
          if (r.height <= 0) return
          const v = (e.clientY - r.top) / r.height
          setSplit(Math.min(0.92, Math.max(0.08, v)))
        }}
        onPointerUp={(e) => {
          draggingRef.current = false
          e.currentTarget.releasePointerCapture(e.pointerId)
          saveSplit(split)
        }}
        onDoubleClick={() => {
          setSplit(0.9)
          saveSplit(0.9)
        }}
      />

      {/* Output (10% by default) */}
      <div
        ref={outputRef}
        style={{ flex: 1 - split + ' 1 0%', display: outputHidden ? 'none' : undefined }}
        className="min-h-0 overflow-auto scroll-area p-2 font-mono text-xs leading-5 text-fg"
      >
        {consoleLines.length === 0 ? (
          <span className="text-muted">
            Output will appear here. Press Run (Ctrl+Enter or Ctrl+S).
          </span>
        ) : (
          consoleLines.map((line, i) => (
            <div
              key={i}
              className={line.startsWith('Error') || line.startsWith('Worker') ? 'text-down' : ''}
            >
              {line}
            </div>
          ))
        )}
      </div>
    </div>
  )
}
