import { useEffect, useRef, useState } from 'react'
import { local } from '../data'
import { useStore } from '../state/store'
import {
  aiBackend,
  getModelChoice,
  getThinking,
  modelLabel,
  setModelChoice,
  setThinking
} from '../ai/aiRuntime'
import type { Backend, ModelChoice } from '../ai/aiRuntime'
import { clearChat, regenerate, sendChat, stopChat, useChat } from '../ai/chatStore'
import { ChatMessage } from './ChatMessage'
import { Icon } from './Icon'

const CONSENT_KEY = 'aiConsent'
const readConsent = () => local.getBool(CONSENT_KEY, false)
const NL = String.fromCharCode(10)
const PROMPTS = [
  { icon: 'trending-up', text: 'RSI 14 strategy: buy under 30, sell over 70' },
  { icon: 'activity', text: 'Add Bollinger Bands with a length input' },
  { icon: 'terminal', text: 'Explain the script in my editor' }
]
const HEAD_BTN =
  'icon-btn h-6 w-6 shrink-0 text-muted hover:bg-border hover:text-fg disabled:opacity-40'

/** Chat panel: slim header, flat replies, one calm composer with the model picker and a round send button. */
export function AiChat() {
  const { msgs, busy, status } = useChat()
  const [backend, setBackend] = useState<Backend | null>(null)
  const [consent, setConsent] = useState(readConsent)
  const [model, setModel] = useState<ModelChoice>(getModelChoice)
  const [think, setThink] = useState(getThinking)
  const [text, setText] = useState('')
  const [secs, setSecs] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    void aiBackend().then(setBackend)
  }, [])
  useEffect(() => {
    if (!busy) return
    setSecs(0)
    const id = setInterval(() => setSecs((s) => s + 1), 1000)
    return () => clearInterval(id)
  }, [busy])
  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [])
  useEffect(() => {
    const el = listRef.current
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 140) el.scrollTop = el.scrollHeight
  }, [msgs, status])

  const ready = backend !== null && backend !== 'none' && consent
  const ask = (q: string) => {
    if (ready) void sendChat(q, useStore.getState().script)
  }
  const submit = () => {
    const q = text.trim()
    if (!q || busy || !ready) return
    setText('')
    ask(q)
  }
  const insert = (code: string) => {
    useStore.getState().setScript(code)
    window.dispatchEvent(new Event('tradingplus:open-console'))
    if (window.matchMedia('(max-width: 767px)').matches) {
      window.dispatchEvent(new Event('tradingplus:close-ai'))
    }
  }
  const accept = () => {
    local.setBool(CONSENT_KEY, true)
    setConsent(true)
  }
  const lastId = msgs.length ? msgs[msgs.length - 1].id : -1
  const canSend = ready && !!text.trim()

  return (
    <aside className="flex w-[22rem] shrink-0 flex-col border-s border-border bg-bg text-xs max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:top-auto max-md:z-[var(--z-phone-panel)] max-md:h-[calc(55dvh+env(safe-area-inset-bottom))] max-md:w-full max-md:border-s-0 max-md:border-t max-md:pb-[env(safe-area-inset-bottom)]">
      <div className="flex items-center gap-2 border-b border-border px-3 py-2">
        <span className="text-[13px] font-semibold text-fg">AI chat</span>
        {backend && backend !== 'none' && (
          <span
            className="flex items-center gap-1 text-[10px] text-muted"
            title={modelLabel(backend)}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-up" />
            {backend === 'wasm' ? 'Local CPU' : 'Local WebGPU'}
          </span>
        )}
        <button
          type="button"
          onClick={clearChat}
          disabled={msgs.length === 0 || busy}
          title="New chat"
          className={HEAD_BTN + ' ms-auto'}
        >
          <Icon name="trash-2" size={14} />
        </button>
        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event('tradingplus:close-ai'))}
          title="Close"
          className={HEAD_BTN}
        >
          <Icon name="x" size={14} />
        </button>
      </div>
      {backend === 'webgpu' && (
        <div className="flex items-center px-3 pt-2 text-muted">
          <select
            value={model}
            disabled={busy}
            onChange={(e) => {
              const c = e.target.value as ModelChoice
              setModelChoice(c)
              setModel(c)
            }}
            title="Model (each is a separate one-time download)"
            className="min-w-0 rounded-md bg-transparent py-0.5 text-[11px] text-muted outline-none hover:text-fg"
          >
            <option value="coder">Qwen2.5-Coder 1.5B</option>
            <option value="qwen3">Qwen3 1.7B</option>
          </select>
        </div>
      )}
      {backend === 'wasm' && ready && (
        <div className="mx-3 mt-2 rounded-lg bg-raised px-2 py-1 text-[11px] text-muted">
          No usable WebGPU here, so the model runs on the CPU and is slow.
        </div>
      )}
      {backend === 'none' && (
        <div className="mx-3 mt-2 rounded-lg border border-down px-2 py-1.5 text-down">
          This browser supports neither WebGPU nor WebAssembly.
        </div>
      )}
      <div
        ref={listRef}
        className="scroll-area flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-3 py-3"
      >
        {backend !== null && backend !== 'none' && !consent && (
          <div className="flex flex-col gap-3 rounded-xl border border-border bg-raised p-3 text-fg">
            <div className="text-[13px] font-semibold">Run a model on this device</div>
            <span className="text-muted">
              {'The first use downloads about 1 GB (' +
                modelLabel(backend) +
                ') from the model host, once. Your prompts and scripts never leave this device. This is the only network use of this feature.'}
            </span>
            <button
              type="button"
              onClick={accept}
              className="rounded-lg bg-accent px-3 py-1.5 font-semibold text-on-accent"
            >
              Allow download and enable
            </button>
          </div>
        )}
        {ready && msgs.length === 0 && (
          <div className="flex flex-1 flex-col justify-center gap-3">
            <div className="flex flex-col items-center gap-1 text-center">
              <span className="text-[13px] font-semibold text-fg">What should we build?</span>
              <span className="text-muted">Describe a script or ask about PlusScript.</span>
            </div>
            <div className="flex flex-col gap-1.5">
              {PROMPTS.map((p) => (
                <button
                  key={p.text}
                  type="button"
                  onClick={() => ask(p.text)}
                  className="flex items-center gap-2 rounded-lg border border-border px-2.5 py-2 text-start text-muted hover:bg-raised hover:text-fg"
                >
                  <Icon name={p.icon} size={14} />
                  <span className="min-w-0 flex-1">{p.text}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        {msgs.map((m) => (
          <ChatMessage
            key={m.id}
            m={m}
            busy={busy}
            status={m.done ? '' : status + ' (' + secs + 's)'}
            last={m.id === lastId}
            onInsert={insert}
            onAsk={ask}
            onRegenerate={() => regenerate(useStore.getState().script)}
          />
        ))}
      </div>
      <div className="px-3 pb-3">
        <div
          className={
            'flex items-end rounded-xl border border-border bg-raised transition-colors focus-within:border-muted' +
            (ready ? '' : ' opacity-50')
          }
        >
          <textarea
            value={text}
            rows={Math.min(6, Math.max(1, text.split(NL).length))}
            disabled={!ready}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                submit()
              }
            }}
            placeholder="Describe a script or ask..."
            className="min-w-0 flex-1 resize-none bg-transparent px-3 py-2.5 text-fg !outline-none placeholder:text-muted"
          />
          <div className="flex shrink-0 items-center gap-2 py-1.5 pe-1.5 text-muted">
            {backend === 'webgpu' && model === 'qwen3' && (
              <label className="flex cursor-pointer items-center gap-1 text-[11px]">
                <input
                  type="checkbox"
                  checked={think}
                  disabled={busy}
                  onChange={(e) => {
                    setThinking(e.target.checked)
                    setThink(e.target.checked)
                  }}
                />
                Think
              </label>
            )}
            <span className="ms-auto" />
            {busy ? (
              <button
                type="button"
                onClick={stopChat}
                title="Stop"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-fg text-bg"
              >
                <Icon name="square" size={11} />
              </button>
            ) : (
              <button
                type="button"
                onClick={submit}
                disabled={!canSend}
                title="Send (Enter)"
                className={
                  'flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors ' +
                  (canSend ? 'bg-fg text-bg' : 'bg-border text-muted')
                }
              >
                <Icon name="arrow-up" size={14} />
              </button>
            )}
          </div>
        </div>
      </div>
    </aside>
  )
}
