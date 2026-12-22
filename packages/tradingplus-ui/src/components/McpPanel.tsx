import { useMcpLog, mcpLog } from '../mcp/mcpLog'

const STATUS: Record<string, string> = {
  off: 'Not enabled. Open the app with ?mcp=<port>.<token> (printed by pnpm mcp).',
  connecting: 'Connecting to the relay...',
  connected: 'Connected to the relay. Waiting for agent calls.',
  error: 'Relay unreachable (retrying). Is pnpm mcp running with this port and token?'
}

/** MCP agent harness: bridge status, the tools the app serves and the calls received. */
export function McpPanel() {
  const { status, tools, calls } = useMcpLog()
  return (
    <aside className="max-md:fixed max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:z-[var(--z-phone-panel)] max-md:h-[calc(55dvh+env(safe-area-inset-bottom))] max-md:pb-[env(safe-area-inset-bottom)] max-md:w-full max-md:border-s-0 max-md:border-t flex w-80 shrink-0 flex-col border-s border-border bg-bg">
      <div className="flex items-center border-b border-border px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-muted">
        <span className="max-md:hidden">MCP</span>
        <span
          className={
            'ms-2 h-2 w-2 rounded-full ' +
            (status === 'connected' ? 'bg-up' : status === 'error' ? 'bg-down' : 'bg-muted')
          }
        />
        <button
          type="button"
          onClick={() => mcpLog.clear()}
          disabled={calls.length === 0}
          className="ms-auto text-[10px] normal-case hover:text-fg disabled:opacity-40"
        >
          Clear calls
        </button>
      </div>
      <p className="px-3 py-2 text-xs text-muted">{STATUS[status]}</p>
      <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wide text-muted">
        {'Tools (' + tools.length + ')'}
      </div>
      <div className="flex flex-wrap gap-1 px-3 pb-2">
        {tools.map((t) => (
          <span
            key={t}
            className="rounded-md bg-raised px-1.5 py-0.5 font-mono text-[10px] text-fg"
          >
            {t}
          </span>
        ))}
      </div>
      <div className="border-y border-border px-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted">
        {'Calls received (' + calls.length + ')'}
      </div>
      <div className="min-h-0 flex-1 overflow-auto scroll-area p-1.5">
        {calls.length === 0 && <p className="px-2 py-3 text-xs text-muted">No calls yet.</p>}
        {calls.map((c) => (
          <details key={c.id} className="mb-1 rounded-md px-1.5 py-1 hover:bg-border">
            <summary className="flex cursor-pointer items-center gap-1.5 text-xs text-fg">
              <span
                className={
                  'h-1.5 w-1.5 shrink-0 rounded-full ' +
                  (c.ok === undefined ? 'bg-orange' : c.ok ? 'bg-up' : 'bg-down')
                }
              />
              <span className="font-mono">{c.tool}</span>
              <span className="ms-auto text-[10px] text-muted">
                {c.ms === undefined ? 'running' : c.ms + 'ms'}
              </span>
            </summary>
            <div className="mt-1 break-all font-mono text-[10px] leading-4 text-muted">
              <div>{'args: ' + c.args}</div>
              <div className={c.ok === false ? 'text-down' : ''}>
                {'result: ' + (c.out ?? '...')}
              </div>
            </div>
          </details>
        ))}
      </div>
    </aside>
  )
}
