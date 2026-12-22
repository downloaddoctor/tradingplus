import { callTool, toolNames } from './mcpTools'
import type { Host } from './mcpTools'
import { mcpLog } from './mcpLog'

// MCP bridge client: opt-in via ?mcp=<port>.<token> (printed by scripts/mcp-server.cjs).
// The relay forwards agent tool calls over Server-Sent Events; mcpTools runs them here and the result is POSTed back.
interface Msg {
  id: number
  type: string
  args: Record<string, unknown>
}

export function startBridge(spec: string, host: Host): () => void {
  const [port, token] = spec.split('.')
  const base = 'http://127.0.0.1:' + port
  mcpLog.setTools(toolNames())
  mcpLog.setStatus('connecting')
  const es = new EventSource(base + '/events?token=' + token)
  es.onopen = () => mcpLog.setStatus('connected')
  es.onerror = () => mcpLog.setStatus('error')
  es.onmessage = (e) => {
    const m = JSON.parse(e.data) as Msg
    const send = (body: object): void => {
      void fetch(base + '/result?token=' + token, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify({ id: m.id, ...body })
      })
    }
    mcpLog.start(m.id, m.type, m.args)
    callTool(host, m.type, m.args).then(
      (result) => {
        const text = JSON.stringify(result) ?? ''
        mcpLog.end(m.id, true, text.startsWith('{"data":"data:image') ? '[image]' : text)
        send({ ok: true, result })
      },
      (err) => {
        const msg = err instanceof Error ? err.message : String(err)
        mcpLog.end(m.id, false, msg)
        send({ ok: false, error: msg })
      }
    )
  }
  return () => {
    es.close()
    mcpLog.setStatus('off')
  }
}
