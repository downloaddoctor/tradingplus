// Trading+ MCP relay (stdio, newline-delimited JSON-RPC 2.0, zero dependencies).
// It holds no data or logic: it advertises the tool schemas (mcp-schemas.cjs) and forwards every tools/call to the
// open Trading+ app through the local bridge (mcp-bridge.cjs). The app runs the tool and returns the result.
// Run: node scripts/mcp-server.cjs   (env TRADINGPLUS_PORT, TRADINGPLUS_TOKEN, TRADINGPLUS_ORIGINS)
const bridge = require('./mcp-bridge.cjs')()
const schemas = require('./mcp-schemas.cjs')

const names = new Set(schemas.map((s) => s.name))
const SLOW = new Set(['sweep', 'walk_forward', 'monte_carlo'])

function reply(id, result, error) {
  const msg = error ? { jsonrpc: '2.0', id, error } : { jsonrpc: '2.0', id, result }
  process.stdout.write(JSON.stringify(msg) + '\n')
}

async function handle(msg) {
  const { id, method, params } = msg
  if (method === 'initialize')
    return reply(id, {
      protocolVersion: (params && params.protocolVersion) || '2024-11-05',
      capabilities: { tools: {} },
      serverInfo: { name: 'tradingplus', version: '0.2.0' }
    })
  if (method === 'ping') return reply(id, {})
  if (method === 'tools/list')
    return reply(id, {
      tools: schemas.map((s) => ({
        name: s.name,
        description: s.description,
        inputSchema: s.inputSchema
      }))
    })
  if (method === 'tools/call') {
    const name = params && params.name
    if (!names.has(name)) return reply(id, null, { code: -32602, message: 'unknown tool' })
    try {
      const out = await bridge.call(
        name,
        (params && params.arguments) || {},
        SLOW.has(name) ? 600000 : 120000
      )
      if (out && typeof out.image === 'string') {
        const { image, mimeType, ...rest } = out
        return reply(id, {
          content: [
            { type: 'image', data: image, mimeType: mimeType || 'image/png' },
            { type: 'text', text: JSON.stringify(rest) }
          ]
        })
      }
      return reply(id, { content: [{ type: 'text', text: JSON.stringify(out) }] })
    } catch (e) {
      return reply(id, {
        isError: true,
        content: [{ type: 'text', text: e instanceof Error ? e.message : String(e) }]
      })
    }
  }
  if (id !== undefined) reply(id, null, { code: -32601, message: 'method not found: ' + method })
}

let buf = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk) => {
  buf += chunk
  let i
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim()
    buf = buf.slice(i + 1)
    if (!line) continue
    let m
    try {
      m = JSON.parse(line)
    } catch {
      reply(null, null, { code: -32700, message: 'parse error' })
      continue
    }
    handle(m).catch((e) => reply(m.id, null, { code: -32603, message: String(e) }))
  }
})
