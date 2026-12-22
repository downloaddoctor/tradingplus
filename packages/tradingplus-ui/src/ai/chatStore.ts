import { useSyncExternalStore } from 'react'
import { local } from '../data'
import { chat } from './aiRuntime'
import { stripThink } from './chatParts'

export interface ChatMsg {
  id: number
  role: 'user' | 'assistant'
  text: string
  done: boolean
  error?: string
  stopped?: boolean
  ms?: number
  at?: number
}
interface ChatState {
  msgs: ChatMsg[]
  busy: boolean
  status: string
}

const KEY = 'aiChat'
const FENCE = String.fromCharCode(96).repeat(3)
const SYSTEM = [
  'You are the Trading+ assistant. You write and explain PlusScript, a Pine-style language, and answer short questions about charts and trading.',
  'Keep answers short. When you give a script, put the whole script in ONE fenced code block.',
  'Script rules: first line is indicator("Title", overlay=true) or strategy("Title", commission_value=0.1, slippage=1).',
  'Use var x = ... to declare, := to reassign, ta.sma/ta.ema/ta.rsi/ta.atr/ta.macd/ta.bbands/ta.crossover/ta.crossunder for indicators.',
  'Draw with plot(series, "title", color=#6688ff). Inputs: input.int(14, "Length"). Strategies: strategy.entry("L", strategy.long, 1), strategy.entry("S", strategy.short, 1), strategy.close("L"), strategy.exit("X", "L", stop=price, limit=price). The direction is always strategy.long or strategy.short, the quantity is required.',
  'Indicator example: indicator("EMA cross", overlay=true), then on separate lines fast = ta.ema(close, input.int(9, "Fast")), slow = ta.ema(close, input.int(21, "Slow")), plot(fast, "fast", color=#6688ff), plot(slow, "slow", color=#ffaa00).',
  'Strategy example: strategy("RSI reversion", commission_value=0.1, slippage=1), then r = ta.rsi(close, 14), then if ta.crossover(r, 30) with the indented line strategy.entry("L", strategy.long, 1), then if ta.crossunder(r, 70) with the indented line strategy.close("L"). Blocks are indented by 4 spaces.',
  'Series: open high low close volume. No imports, no external calls.'
].join(' ')
const WANTS_SCRIPT = /script|code|this|fix|explain|error|improve|change|add|remove/i

function load(): ChatMsg[] {
  return local
    .getArray<ChatMsg>(KEY, [])
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string')
    .map((m) => ({ ...m, done: true }))
}

let state: ChatState = { msgs: load(), busy: false, status: '' }
let nextId = state.msgs.reduce((n, m) => Math.max(n, m.id), 0) + 1
let ctl: AbortController | null = null
const listeners = new Set<() => void>()
const set = (next: Partial<ChatState>): void => {
  state = { ...state, ...next }
  listeners.forEach((l) => l())
}
const persist = (): void => local.setArray(KEY, state.msgs.filter((m) => m.done).slice(-40))
const pushStep = (t: string): void => set({ status: t })

/** Sends a question; the reply streams into the last message. History is the last few finished messages. */
export async function sendChat(text: string, script?: string): Promise<void> {
  const q = text.trim()
  if (!q || state.busy) return
  const prior = state.msgs
    .filter((m) => m.done && !m.error && m.text)
    .slice(-6)
    .map((m) =>
      m.role === 'user'
        ? { role: 'user' as const, content: m.text }
        : { role: 'assistant' as const, content: stripThink(m.text) }
    )
  let content = q
  if (script && !q.includes(FENCE) && WANTS_SCRIPT.test(q)) {
    content += '\n\nCurrent editor script:\n' + FENCE + '\n' + script.slice(0, 3000) + '\n' + FENCE
  }
  const user: ChatMsg = { id: nextId++, role: 'user', text: q, done: true, at: Date.now() }
  const bot: ChatMsg = { id: nextId++, role: 'assistant', text: '', done: false, at: Date.now() }
  const c = new AbortController()
  ctl = c
  const t0 = Date.now()
  set({
    msgs: [...state.msgs, user, bot],
    busy: true,
    status: 'Starting'
  })
  const patch = (p: Partial<ChatMsg>) =>
    set({ msgs: state.msgs.map((m) => (m.id === bot.id ? { ...m, ...p } : m)) })
  let lastPaint = 0
  let started = false
  try {
    const reply = await chat(
      [{ role: 'system', content: SYSTEM }, ...prior, { role: 'user', content }],
      pushStep,
      (t) => {
        if (!started) {
          started = true
          pushStep('Writing')
        }
        const now = Date.now()
        if (now - lastPaint < 60) return
        lastPaint = now
        patch({ text: t })
      },
      { signal: c.signal }
    )
    patch({ text: reply, done: true, stopped: c.signal.aborted, ms: Date.now() - t0 })
  } catch (e) {
    patch({ done: true, error: e instanceof Error ? e.message : String(e), ms: Date.now() - t0 })
  } finally {
    ctl = null
    set({ busy: false, status: '' })
    persist()
  }
}

export function stopChat(): void {
  ctl?.abort()
}

export function clearChat(): void {
  ctl?.abort()
  set({ msgs: [] })
  persist()
}

/** Drops the last answer and asks the same question again. */
export function regenerate(script?: string): void {
  if (state.busy) return
  let i = state.msgs.length - 1
  while (i >= 0 && state.msgs[i].role !== 'user') i--
  if (i < 0) return
  const q = state.msgs[i].text
  set({ msgs: state.msgs.slice(0, i) })
  void sendChat(q, script)
}

export function useChat(): ChatState {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => state
  )
}
