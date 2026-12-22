import { useEffect, useState } from 'react'
import { visibleInterval } from '../data'
import { Icon } from './Icon'
import { TextField } from './Field'
import { SECTION_LABELS, allowedSecs, useSync, usingRest } from '../sync/sync'
import type { Peer, Sec } from '../sync/sync'
import { useLayouts } from '../chart/layoutManager'
import { Address } from './SyncServer'
import { SyncCopy } from './SyncCopy'
import { primary, ghost, box, pick, MODES, GROUPS, ago, signature, summary, Avatar } from './syncUi'

/** What the other device has open: its current layout first; layouts identical to ours are not listed as theirs. */
function PeerLayouts({ peer, close }: { peer: Peer; close: () => void }) {
  const s = useSync()
  useLayouts((x) => x.list)
  useLayouts((x) => x.active)
  const t = s.theirs[peer.id]
  if (!t || t === 'loading')
    return <p className={'px-3 py-2.5 text-muted'}>Looking at {peer.name}...</p>
  const own = useLayouts.getState().exportState().list
  const mine = new Map(own.filter((l) => !l.origin).map((l) => [signature(l), l]))
  const rows = t.list
    .map((l, i) => ({ l, i, same: mine.get(signature(l)), now: i === t.active }))
    .filter((r) => r.now || !r.same)
    .sort((a, b) => Number(b.now) - Number(a.now))
  return (
    <div className="flex flex-col">
      {t.yours && (
        <p className={'flex items-center gap-2 px-3 py-2.5 text-muted'}>
          <Icon name="eye" size={14} />
          Viewing your layout
        </p>
      )}
      {rows.map(({ l, i, same, now }) => (
        <div key={i} className="flex items-center gap-3 px-3 py-2">
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2">
              <span className={'truncate font-semibold text-fg'}>{l.name}</span>
              {now && (
                <span className="shrink-0 rounded-full border border-accent px-1.5 text-[10px] text-accent">
                  Open there
                </span>
              )}
            </span>
            <span className={'block truncate text-[11px] text-muted'}>
              {now && t.symbol ? t.symbol + ' · ' : ''}
              {same ? 'Same as your ' + same.name : summary(l)}
            </span>
          </span>
          <button
            type="button"
            className={ghost}
            onClick={() => {
              if (same) useLayouts.getState().switchTo(same.id)
              else s.openLayout(peer.id, i)
              close()
            }}
          >
            View
          </button>
        </div>
      ))}
      {rows.length === 0 && !t.yours && (
        <p className={'px-3 py-2.5 text-muted'}>Nothing different from your layouts.</p>
      )}
    </div>
  )
}

/** Every device found, with its connection state, settings and layouts. */
export function Devices({ close }: { close: () => void }) {
  const s = useSync()
  const [open, setOpen] = useState<string>()
  const liveIds = s.peers
    .filter((p) => s.links.includes(p.id) && s.sharing && p.sharing)
    .map((p) => p.id)
    .join(',')
  // keeps "Viewing now" current while the dialog is open
  useEffect(() => {
    if (!liveIds) return
    const run = () => {
      for (const id of liveIds.split(',')) useSync.getState().fetchLayouts(id)
    }
    run()
    return visibleInterval(run, usingRest() ? 30000 : 4000)
  }, [liveIds])
  if (s.peers.length === 0) return <Address />
  return (
    <div className="flex flex-col gap-2">
      {s.peers.map((p) => {
        const linked = s.links.includes(p.id)
        const asked = s.asked.includes(p.id)
        const mode = (s.per[p.id] ?? s).mode
        const live = linked && s.sharing && p.sharing
        const status = live
          ? 'Syncing' + (s.last[p.id] ? ' · updated ' + ago(s.last[p.id]) : '')
          : linked
            ? !s.sharing
              ? 'Connected. Turn Sync on here to start.'
              : 'Connected. Waiting for them to turn Sync on.'
            : asked
              ? 'Waiting for them to allow'
              : 'Not connected'
        return (
          <div key={p.id} className={box(live)}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3">
              <Avatar kind={p.kind} on={live} />
              <span className="min-w-[120px] flex-1">
                <span className={'block truncate text-sm font-semibold text-fg'}>{p.name}</span>
                <span className={'block text-[11px] text-muted'}>
                  #{p.id.slice(0, 6)} · {status}
                </span>
              </span>
              {linked ? (
                <>
                  <button
                    type="button"
                    aria-expanded={open === p.id}
                    className={ghost + ' inline-flex items-center gap-1 whitespace-nowrap'}
                    onClick={() => setOpen(open === p.id ? undefined : p.id)}
                  >
                    <Icon name="settings" size={13} />
                    <span className="capitalize">{mode}</span>
                  </button>
                  <button type="button" className={ghost} onClick={() => s.unlink(p.id)}>
                    Disconnect
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className={primary}
                  disabled={asked}
                  onClick={() => s.request(p.id)}
                >
                  {asked ? 'Waiting...' : 'Connect'}
                </button>
              )}
            </div>
            {linked && open === p.id && (
              <div className={'border-t border-border'}>
                <PeerSettings peer={p.id} />
              </div>
            )}
            {live && (
              <div className={'border-t border-border'}>
                <PeerLayouts peer={p} close={close} />
              </div>
            )}
            {live && (
              <div className={'border-t border-border'}>
                <SyncCopy peer={p.id} />
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

/** What this one connection syncs: its own mode and sections, kept per device. */
export function PeerSettings({ peer }: { peer: string }) {
  const s = useSync()
  const [name, setName] = useState('')
  const own = s.per[peer]
  const { mode, custom } = own ?? s
  const same = (a: Sec[], b: Sec[]) => a.length === b.length && a.every((x) => b.includes(x))
  const save = () => {
    if (!name.trim() || custom.length === 0) return
    s.savePreset(name, peer)
    setName('')
  }
  return (
    <div className="flex flex-col gap-3 p-3">
      <div className="flex items-center gap-2">
        <span className={'flex-1 text-[10px] font-semibold uppercase tracking-wide text-muted'}>
          Sync with this device
        </span>
        {own && (
          <button type="button" className={ghost} onClick={() => s.resetPeer(peer)}>
            Use default
          </button>
        )}
      </div>
      <div className="flex gap-2">
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            aria-pressed={mode === m.id}
            onClick={() => s.setMode(m.id, peer)}
            className={
              pick(mode === m.id) +
              ' flex flex-1 flex-col items-center gap-1 py-2 text-[11px] font-semibold'
            }
          >
            <Icon name={m.icon} size={16} />
            {m.title}
          </button>
        ))}
      </div>
      <p className="text-muted">{MODES.find((m) => m.id === mode)?.text}</p>
      {mode === 'all' && allowedSecs(peer).has('credentials') && (
        <p className="text-[11px] text-warn">
          Access tokens cross your local network without encryption. Use All only between devices
          you trust.
        </p>
      )}
      {mode === 'custom' && (
        <div className="flex flex-col gap-3">
          {s.presets.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {s.presets.map((p) => (
                <span key={p.id} className={'flex items-center ' + pick(same(p.secs, custom))}>
                  <button
                    type="button"
                    className={'py-1 ps-2.5 pe-1.5 font-semibold text-fg'}
                    onClick={() => s.applyPreset(p.id, peer)}
                  >
                    {p.name}
                  </button>
                  <button
                    type="button"
                    aria-label={'Delete template ' + p.name}
                    className={'py-1 pe-2 ps-1 hover:text-down text-muted'}
                    onClick={() => s.deletePreset(p.id)}
                  >
                    <Icon name="x" size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}
          {GROUPS.map((g) => (
            <div key={g.title}>
              <div className={'mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted'}>
                {g.title}
              </div>
              <div className="grid grid-cols-1 gap-x-3 sm:grid-cols-2">
                {g.secs.map((k) => (
                  <label key={k} className="flex cursor-pointer items-center gap-2 py-1">
                    <input
                      type="checkbox"
                      checked={custom.includes(k)}
                      onChange={() => s.toggleSec(k, peer)}
                      className="op-check"
                    />
                    <span className="flex-1">{SECTION_LABELS[k]}</span>
                  </label>
                ))}
              </div>
            </div>
          ))}
          <div className="flex items-center gap-2">
            <TextField
              dense
              className="min-w-0 flex-1"
              placeholder="Template name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') save()
              }}
            />
            <button
              type="button"
              className={ghost}
              disabled={!name.trim() || custom.length === 0}
              onClick={save}
            >
              Save template
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
