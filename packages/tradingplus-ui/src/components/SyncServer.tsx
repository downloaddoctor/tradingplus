import { useEffect, useState } from 'react'
import { Icon } from './Icon'
import { useSync } from '../sync/sync'
import { primary, ghost, box } from './syncUi'

/** How to reach this app from another device; shown while no device is listed. */
export function Address() {
  const [copied, setCopied] = useState(false)
  const url = window.location.origin
  const host = window.location.hostname
  const local = host === 'localhost' || host.startsWith('127.') || host === '[::1]'
  const copy = () => {
    try {
      void navigator.clipboard.writeText(url).then(() => {
        setCopied(true)
        window.setTimeout(() => setCopied(false), 1200)
      })
    } catch {
      // clipboard blocked (plain http): the address stays selectable
    }
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="text-muted">
        Join the same Wi-Fi on your other device and open this address. It appears here by itself.
      </p>
      <div
        className={
          'flex items-center gap-2 rounded-md border bg-raised py-1 pe-1 ps-2.5 border-border'
        }
      >
        <code className={'min-w-0 flex-1 select-all truncate font-mono text-[11px] text-fg'}>
          {url}
        </code>
        <button type="button" title="Copy" className="icon-btn h-6 w-6 shrink-0" onClick={copy}>
          <Icon
            name={copied ? 'check' : 'copy'}
            size={13}
            style={copied ? { color: 'var(--color-up)' } : undefined}
          />
        </button>
      </div>
      {local && (
        <p className="text-[11px] text-warn">
          This address only works on this device. Use the Network line printed by pnpm dev:lan.
        </p>
      )}
    </div>
  )
}

/** Other servers on the network are found by themselves; the 6-character code is offered only when that takes long. */
export function ServerAddress() {
  const f = useSync((s) => s.finder)
  const connect = useSync((s) => s.connect)
  const enableLan = useSync((s) => s.enableLan)
  const online = useSync((s) => s.online)
  const [code, setCode] = useState('')
  const [slow, setSlow] = useState(false)
  const found = f.auto.length + f.linked.length > 0
  useEffect(() => {
    if (found) return undefined
    const t = window.setTimeout(() => setSlow(true), 10000)
    return () => window.clearTimeout(t)
  }, [found])
  const ok = /^[0-9A-Za-z]{6}/.test(code.trim()) && code.trim().length === 6
  const submit = () => {
    if (!ok) return
    connect(code.trim().toUpperCase(), true)
    setCode('')
  }
  const typing = slow && !found && !f.lan
  return (
    <div className={'mb-2 p-3 ' + box(found)}>
      <span className={'block font-semibold text-fg'}>Other servers on this network</span>
      <span className={'mb-2 block text-[11px] text-muted'}>
        {found
          ? 'Linked automatically. The devices of those servers are listed here.'
          : typing
            ? 'Nothing found yet. ' +
              (f.codes.length > 0 ? 'Code of this device: ' + f.codes.join(' or ') + '. ' : '') +
              'Type the code shown on the other device. Both run the server on the same network.'
            : f.lan
              ? 'This server only listens on this device. Discover opens it to the local network and looks for other devices.'
              : 'Looking for other devices on this network...'}
      </span>
      {f.addrs.length > 0 && (
        <div className="mb-2 flex flex-col gap-1">
          <span className={'text-[11px] text-muted'}>
            This device on the network (open on the other device):
          </span>
          {f.addrs.map((a) => (
            <code key={a} className={'select-all font-mono text-[11px] text-fg'}>
              {'http://' + a}
            </code>
          ))}
        </div>
      )}
      {f.lan && (
        <button type="button" className={primary} onClick={enableLan}>
          Discover devices
        </button>
      )}
      {typing && (
        <div className="flex items-center gap-2">
          <input
            className={
              'h-8 min-w-0 flex-1 rounded-md border bg-transparent px-2 text-xs uppercase ' +
              'border-border text-fg'
            }
            value={code}
            maxLength={6}
            placeholder="6-character code"
            onChange={(e) => setCode(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit()
            }}
          />
          <button type="button" className={primary} disabled={!online || !ok} onClick={submit}>
            Connect
          </button>
        </div>
      )}
      {f.auto.map((c) => (
        <div key={'a' + c} className={'mt-2 flex items-center gap-2 text-xs text-fg'}>
          <span className="min-w-0 flex-1 truncate">{c}</span>
          <span className="text-muted">found automatically</span>
        </div>
      ))}
      {f.linked.map((c) => (
        <div key={c} className={'mt-2 flex items-center gap-2 text-xs text-fg'}>
          <span className="min-w-0 flex-1 truncate">{c}</span>
          <button type="button" className={ghost} onClick={() => connect(c, false)}>
            Disconnect
          </button>
        </div>
      ))}
    </div>
  )
}
