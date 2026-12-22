// Manual MCP client: launches scripts/mcp-server.cjs, waits for the app tab to connect to the bridge, then calls tools.
// Usage: node scripts/mcp-call.cjs [port=7391] [token=dev]   (open http://localhost:5173/?mcp=<port>.<token> in the browser)
const { spawn } = require('child_process')
const fs = require('fs')
const path = require('path')
const port = process.argv[2] || '7391'
const token = process.argv[3] || 'dev'
const p = spawn(process.execPath, [path.join(__dirname, 'mcp-server.cjs')], {
  stdio: ['pipe', 'pipe', 'pipe'],
  env: { ...process.env, TRADINGPLUS_PORT: port, TRADINGPLUS_TOKEN: token }
})
let connected
const ready = new Promise((r) => (connected = r))
p.stderr.setEncoding('utf8')
p.stderr.on('data', (c) => {
  process.stderr.write(c)
  if (c.includes('browser connected')) connected()
})
const waiting = new Map()
let buf = ''
p.stdout.setEncoding('utf8')
p.stdout.on('data', (c) => {
  buf += c
  let i
  while ((i = buf.indexOf('\n')) >= 0) {
    const m = JSON.parse(buf.slice(0, i))
    buf = buf.slice(i + 1)
    const w = waiting.get(m.id)
    if (w) {
      waiting.delete(m.id)
      w(m)
    }
  }
})
let n = 0
const rpc = (method, params) =>
  new Promise((res) => {
    const id = ++n
    waiting.set(id, res)
    p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
  })
const call = async (name, args) => {
  const r = (await rpc('tools/call', { name, arguments: args })).result
  const text = (r.content.find((c) => c.type === 'text') || { text: '' }).text
  const image = r.content.find((c) => c.type === 'image')
  console.log('\n== ' + name + (r.isError ? ' (ERROR)' : '') + ' [' + text.length + ' chars]')
  console.log(text.length > 1200 ? text.slice(0, 1200) + ' ...' : text)
  if (image) console.log('[image ' + image.data.length + ' base64 chars]')
  return r.isError ? null : JSON.parse(text)
}
;(async () => {
  await rpc('initialize', { protocolVersion: '2024-11-05' })
  console.log(
    'waiting for the app tab (open http://localhost:5173/?mcp=' + port + '.' + token + ') ...'
  )
  const t = setTimeout(() => {
    console.log('timeout: no browser connected in 60s')
    p.kill()
    process.exit(1)
  }, 60000)
  await ready
  clearTimeout(t)
  const src = fs.readFileSync(
    path.join(__dirname, '..', 'docs', 'tests', '77-mcp-strategy.ops'),
    'utf8'
  )
  const tf = 300
  await call('datasets', {})
  const info = await call('dataset_info', { timeframe: tf })
  await call('summarize', { timeframe: tf, buckets: 8 })
  await call('get_bars', { timeframe: tf, limit: 3, fields: 'time,close' })
  await call('run_backtest', {
    timeframe: tf,
    source: src,
    inputs: { fast: 10, slow: 30 },
    trades: 3
  })
  await call('sweep', {
    timeframe: tf,
    source: src,
    grid: { fast: [5, 10, 15], slow: [20, 30, 40] },
    minTrades: 1,
    top: 3
  })
  if (info)
    await call('annotate', {
      items: [{ type: 'hline', price: info.lastTrainClose, color: '#ff0000' }]
    })
  await call('render_chart', { width: 700 })
  p.kill()
  process.exit(0)
})()
