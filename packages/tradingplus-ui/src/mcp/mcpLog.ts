import { useSyncExternalStore } from 'react'

// Live view of the MCP bridge for the UI: connection status, advertised tools and the calls received.
interface McpCall {
  id: number
  tool: string
  args: string
  at: number
  ms?: number
  ok?: boolean
  out?: string
}
export interface McpState {
  status: 'off' | 'connecting' | 'connected' | 'error'
  tools: string[]
  calls: McpCall[]
}

const MAX_CALLS = 100
let state: McpState = { status: 'off', tools: [], calls: [] }
const listeners = new Set<() => void>()
const set = (next: Partial<McpState>): void => {
  state = { ...state, ...next }
  listeners.forEach((l) => l())
}
const clip = (s: string, n: number): string => (s.length > n ? s.slice(0, n) + '...' : s)

export const mcpLog = {
  setStatus: (status: McpState['status']) => set({ status }),
  setTools: (tools: string[]) => set({ tools }),
  start(id: number, tool: string, args: unknown): void {
    const call: McpCall = { id, tool, args: clip(JSON.stringify(args ?? {}), 300), at: Date.now() }
    set({ calls: [call, ...state.calls].slice(0, MAX_CALLS) })
  },
  end(id: number, ok: boolean, out: string): void {
    set({
      calls: state.calls.map((c) =>
        c.id === id ? { ...c, ok, out: clip(out, 600), ms: Date.now() - c.at } : c
      )
    })
  },
  clear: () => set({ calls: [] })
}

export function useMcpLog(): McpState {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => state
  )
}
