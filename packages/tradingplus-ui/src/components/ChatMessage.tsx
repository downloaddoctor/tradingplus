import { useMemo, useState } from 'react'
import type { ChatMsg } from '../ai/chatStore'
import { parseParts } from '../ai/chatParts'
import { diagnose } from '../script/scriptDiagnostics'
import { Icon } from './Icon'

const FENCE = String.fromCharCode(96).repeat(3)
const NL = String.fromCharCode(10)
const ACT =
  'flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] text-muted hover:bg-border hover:text-fg disabled:opacity-40'

function useCopy(text: string) {
  const [ok, setOk] = useState(false)
  const copy = () => {
    void navigator.clipboard?.writeText(text).then(() => {
      setOk(true)
      window.setTimeout(() => setOk(false), 1200)
    })
  }
  return [ok, copy] as const
}

const clock = (at?: number): string =>
  at ? new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''
const dur = (ms: number): string => {
  const s = Math.round(ms / 1000)
  return s < 60 ? (ms / 1000).toFixed(1) + 's' : Math.floor(s / 60) + 'm ' + (s % 60) + 's'
}

interface CodeProps {
  code: string
  lang: string
  open: boolean
  busy: boolean
  onInsert: (code: string) => void
  onAsk: (q: string) => void
}

function CodeBlock({ code, lang, open, busy, onInsert, onAsk }: CodeProps) {
  const [ok, copy] = useCopy(code)
  const isScript = !open && /(indicator|strategy)[(]/.test(code)
  const err = useMemo(() => (isScript ? diagnose(code) : null), [code, isScript])
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-raised">
      <div className="flex items-center gap-1 border-b border-border px-2 py-1 text-[10px] text-muted">
        <span className="font-mono">{lang || 'code'}</span>
        {isScript && err && (
          <span className="text-down" title={err.message}>
            {'error, line ' + err.line}
          </span>
        )}
        {isScript && !err && <span className="text-up">syntax OK</span>}
        <span className="ms-auto flex items-center gap-0.5">
          {err && (
            <button
              type="button"
              disabled={busy}
              className={ACT + ' !text-down'}
              onClick={() =>
                onAsk(
                  'Fix this error: ' +
                    err.message +
                    ' (line ' +
                    err.line +
                    ') in this script:' +
                    NL +
                    FENCE +
                    NL +
                    code +
                    NL +
                    FENCE
                )
              }
            >
              Fix
            </button>
          )}
          <button type="button" onClick={copy} className={ACT} title="Copy code">
            <Icon name={ok ? 'check' : 'copy'} size={12} />
          </button>
          <button
            type="button"
            disabled={open}
            onClick={() => onInsert(code)}
            className={ACT + ' !text-accent'}
          >
            <Icon name="terminal" size={12} />
            Insert
          </button>
        </span>
      </div>
      <pre className="scroll-area max-h-72 overflow-auto p-2 font-mono text-[11px] leading-4 text-fg">
        <code>{code}</code>
      </pre>
    </div>
  )
}

interface MsgProps {
  m: ChatMsg
  busy: boolean
  status: string
  last: boolean
  onInsert: (code: string) => void
  onAsk: (q: string) => void
  onRegenerate: () => void
}

export function ChatMessage({ m, busy, status, last, onInsert, onAsk, onRegenerate }: MsgProps) {
  const [ok, copy] = useCopy(m.text)
  const parts = useMemo(() => (m.role === 'assistant' ? parseParts(m.text) : []), [m.role, m.text])
  if (m.role === 'user') {
    return (
      <div className="flex flex-col items-end gap-1 self-end">
        <div className="max-w-full whitespace-pre-wrap break-words rounded-xl bg-raised px-3 py-2 text-fg">
          {m.text}
        </div>
        {m.at && <span className="text-[10px] text-muted">{clock(m.at)}</span>}
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-2 text-fg">
      {!m.done && (
        <div className="flex min-w-0 items-center gap-2 text-muted">
          <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-accent" />
          <span className="min-w-0 truncate">{status.replace(/[.]+$/, '') + '...'}</span>
        </div>
      )}
      {m.done && m.ms !== undefined && !m.error && (
        <div className="flex items-center gap-1.5 text-[11px] text-muted">
          <Icon name="check" size={12} />
          {(m.stopped ? 'Stopped after ' : 'Completed in ') + dur(m.ms)}
        </div>
      )}
      {parts.map((p, i) => {
        if (p.kind === 'think') {
          return (
            <details key={i} open={p.open} className="rounded-xl border border-border px-2 py-1">
              <summary
                className={
                  'cursor-pointer select-none text-[11px] text-muted' +
                  (p.open && !m.done ? ' animate-pulse' : '')
                }
              >
                {p.open && !m.done ? 'Thinking...' : 'Thought process'}
              </summary>
              <div className="mt-1 whitespace-pre-wrap break-words text-[11px] italic text-muted">
                {p.text}
              </div>
            </details>
          )
        }
        if (p.kind === 'code') {
          return (
            <CodeBlock
              key={i}
              code={p.text}
              lang={p.lang ?? ''}
              open={p.open && !m.done}
              busy={busy}
              onInsert={onInsert}
              onAsk={onAsk}
            />
          )
        }
        return (
          <div key={i} className="whitespace-pre-wrap break-words leading-5">
            {p.text}
          </div>
        )
      })}
      {m.error && (
        <div className="rounded-xl border border-down px-2 py-1 text-down">
          {'AI failed: ' + m.error}
        </div>
      )}
      {m.done && (
        <div className="flex items-center gap-0.5 text-[10px] text-muted">
          {last && (
            <button
              type="button"
              disabled={busy}
              onClick={onRegenerate}
              className={ACT}
              title="Regenerate"
            >
              <Icon name="refresh-cw" size={12} />
            </button>
          )}
          {m.text && (
            <button type="button" onClick={copy} className={ACT} title="Copy reply">
              <Icon name={ok ? 'check' : 'copy'} size={12} />
            </button>
          )}
          <span className="ms-auto truncate ps-2">{clock(m.at)}</span>
        </div>
      )}
    </div>
  )
}
