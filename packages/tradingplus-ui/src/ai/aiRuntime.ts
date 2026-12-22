import type { ChatCompletionMessageParam } from '@mlc-ai/web-llm'

export type Backend = 'webgpu' | 'wasm' | 'none'
/** Receives the whole reply so far, every time a new piece arrives. */
export type TokenSink = (textSoFar: string) => void
export interface RunOpts {
  signal?: AbortSignal
}
type Runner = (
  messages: ChatCompletionMessageParam[],
  onToken?: TokenSink,
  opts?: RunOpts
) => Promise<string>

import { local } from '../data'

// Opt-in local model: the weights are fetched once from the model host after explicit consent, then cached by the browser.
export const MODELS = {
  coder: 'Qwen2.5-Coder-1.5B-Instruct-q4f16_1-MLC',
  qwen3: 'Qwen3-1.7B-q4f16_1-MLC'
} as const
export type ModelChoice = keyof typeof MODELS
const CHOICE_KEY = 'aiModel'
const THINK_KEY = 'aiThink'
let choice: ModelChoice = local.getString(CHOICE_KEY, 'coder') === 'qwen3' ? 'qwen3' : 'coder'
let thinking = local.getBool(THINK_KEY, false)
export const getModelChoice = (): ModelChoice => choice
export const getThinking = (): boolean => thinking
/** Qwen3 only: let it reason first (shown as a collapsible Thinking block). Slower, off by default. */
export function setThinking(v: boolean): void {
  thinking = v
  local.setBool(THINK_KEY, v)
}
/** Switches the WebGPU model; the next generate loads it (the old engine is dropped). */
export function setModelChoice(c: ModelChoice): void {
  choice = c
  runner = null
  local.setString(CHOICE_KEY, c)
}
// CPU fallback (WebAssembly via llama.cpp) for devices without a usable WebGPU adapter.
const WASM_MODEL = {
  repo: 'Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF',
  file: 'qwen2.5-coder-1.5b-instruct-q4_k_m.gguf'
}

let backend: Backend | null = null
let runner: Promise<Runner> | null = null

export function hasWebGPU(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator
}

export function modelLabel(b: Backend): string {
  return b === 'wasm' ? WASM_MODEL.repo + ' (CPU)' : MODELS[choice]
}

/** True only when the browser really hands out a GPU device (navigator.gpu alone is not enough). */
export async function gpuAdapter(): Promise<boolean> {
  if (!hasWebGPU()) return false
  try {
    const gpu = (
      navigator as unknown as {
        gpu: {
          requestAdapter: () => Promise<{
            requestDevice: () => Promise<{ destroy: () => void }>
          } | null>
        }
      }
    ).gpu
    const adapter = await gpu.requestAdapter()
    if (!adapter) return false
    const device = await adapter.requestDevice()
    device.destroy()
    return true
  } catch {
    return false
  }
}

/** WebGPU when a device exists, else the WebAssembly CPU path, else none. */
export async function aiBackend(): Promise<Backend> {
  if (backend) return backend
  backend = (await gpuAdapter()) ? 'webgpu' : typeof WebAssembly === 'object' ? 'wasm' : 'none'
  return backend
}

async function createWebGpuRunner(onProgress: (text: string) => void): Promise<Runner> {
  const m = await import('@mlc-ai/web-llm')
  const e = await m.CreateMLCEngine(MODELS[choice], {
    initProgressCallback: (r) => {
      const p = Math.round(r.progress * 100)
      onProgress(
        r.text.toLowerCase().includes('fetch')
          ? 'Downloading model ' + p + '%'
          : 'Loading model ' + p + '%'
      )
    }
  })
  return async (messages, onToken, opts) => {
    const think = choice === 'qwen3' && thinking
    const noThink = choice === 'qwen3' && !thinking
    const sent = noThink
      ? messages.map((x, i) =>
          i === messages.length - 1 && x.role === 'user' && typeof x.content === 'string'
            ? { ...x, content: x.content + ' /no_think' }
            : x
        )
      : messages
    const onAbort = () => void e.interruptGenerate()
    opts?.signal?.addEventListener('abort', onAbort)
    try {
      const stream = await e.chat.completions.create({
        messages: sent,
        temperature: think ? 0.6 : 0.2,
        max_tokens: think ? 3000 : 1500,
        stream: true
      })
      let out = ''
      for await (const c of stream) {
        out += c.choices[0]?.delta?.content ?? ''
        onToken?.(out)
      }
      return out
    } finally {
      opts?.signal?.removeEventListener('abort', onAbort)
    }
  }
}

async function createWasmRunner(onProgress: (text: string) => void): Promise<Runner> {
  const { Wllama } = await import('@wllama/wllama')
  const wasm = (await import('@wllama/wllama/esm/wasm/wllama.wasm?url')).default
  const w = new Wllama({ default: wasm })
  await w.loadModelFromHF(WASM_MODEL, {
    progressCallback: ({ loaded, total }) => {
      const pct = Math.round((loaded / Math.max(total, 1)) * 100)
      const mb = (n: number) => Math.round(n / 1048576)
      onProgress(
        pct >= 100
          ? 'Loading model into memory'
          : 'Downloading ' + pct + '% (' + mb(loaded) + '/' + mb(total) + ' MB)'
      )
    }
  })
  onProgress('Generating on CPU')
  return async (messages, onToken, opts) => {
    const plain = messages.map((m) => ({
      role: m.role === 'system' || m.role === 'assistant' ? m.role : ('user' as const),
      content: typeof m.content === 'string' ? m.content : ''
    }))
    let out = ''
    try {
      const stream = await w.createChatCompletion({
        messages: plain,
        temperature: 0.2,
        max_tokens: 1500,
        stream: true,
        abortSignal: opts?.signal
      })
      for await (const c of stream) {
        out += c.choices[0]?.delta?.content ?? ''
        onToken?.(out)
      }
    } catch (e) {
      if (!opts?.signal?.aborted) throw e
    }
    return out
  }
}

function loadRunner(onProgress: (text: string) => void): Promise<Runner> {
  if (!runner) {
    runner = aiBackend()
      .then((b) => {
        if (b === 'none') throw new Error('This browser has neither WebGPU nor WebAssembly')
        return b === 'webgpu' ? createWebGpuRunner(onProgress) : createWasmRunner(onProgress)
      })
      .catch((e) => {
        runner = null
        throw e
      })
  }
  return runner
}

export async function chat(
  messages: ChatCompletionMessageParam[],
  onProgress: (text: string) => void,
  onToken?: TokenSink,
  opts?: RunOpts
): Promise<string> {
  onProgress('Preparing model')
  const run = await loadRunner(onProgress)
  onProgress('Thinking')
  return run(messages, onToken, opts)
}
