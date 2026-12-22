import { useEffect, useState } from 'react'
import { Modal } from './Modal'
import { Icon } from './Icon'
import { TextField, Toggle } from './Field'
import type { Layout } from '../chart/layoutManager'
import { SECTION_LABELS, MY_KIND, useSync } from '../sync/sync'
import { useLayouts } from '../chart/layoutManager'
import { ServerAddress } from './SyncServer'
import { Devices, PeerSettings } from './SyncDevices'
import { primary, ghost, box, PROMISES, ago, summary, Heading, Avatar } from './syncUi'

import { SYNC_EVENT } from './viewEvents'

/** Our own layouts, and which connected devices are viewing each of them. */
function YourLayouts() {
  const s = useSync()
  useLayouts((x) => x.list)
  useLayouts((x) => x.active)
  const all = useLayouts.getState().exportState()
  const own = all.list.filter((l) => !l.origin)
  const viewers = (l: Layout) =>
    s.peers.filter((p) => {
      const t = s.theirs[p.id]
      return (
        s.links.includes(p.id) &&
        t !== undefined &&
        t !== 'loading' &&
        t.viewing !== '' &&
        (t.viewing === l.sid || t.viewing === l.id)
      )
    })
  if (s.links.length === 0 || own.length === 0) return null
  return (
    <div>
      <Heading>Your layouts</Heading>
      <div className={'flex flex-col ' + box()}>
        {own.map((l, i) => {
          const v = viewers(l)
          return (
            <div
              key={l.id}
              className={
                'flex items-center gap-3 px-3 py-2 ' + (i > 0 ? 'border-t border-border' : '')
              }
            >
              <span className="min-w-0 flex-1">
                <span className={'block truncate font-semibold text-fg'}>{l.name}</span>
                <span className={'block truncate text-[11px] text-muted'}>{summary(l)}</span>
              </span>
              <span className={'shrink-0 text-[11px] text-muted'}>
                {v.length > 0 ? 'Viewed by ' + v.map((p) => p.name).join(', ') : 'Not viewed'}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** Synced edits, newest first: which device (by id) changed what. */
function Changes() {
  const log = useSync((s) => s.log)
  const me = useSync((s) => s.me.id)
  if (log.length === 0) return <p className="text-muted">No changes synced yet.</p>
  return (
    <ul className={'max-h-40 overflow-auto px-3 py-1 ' + box()}>
      {log.map((c) => (
        <li key={c.cid + c.by} title={'Change ' + c.cid} className="flex items-center gap-2 py-1">
          <span className={'shrink-0 font-semibold text-fg'}>{c.by === me ? 'You' : c.name}</span>
          <span className={'shrink-0 font-mono text-[10px] text-muted'}>#{c.by.slice(0, 6)}</span>
          <span className="min-w-0 flex-1 truncate">{SECTION_LABELS[c.sec]}</span>
          <span className={'shrink-0 text-[11px] text-muted'}>{ago(c.at)}</span>
        </li>
      ))}
    </ul>
  )
}

/** Device sync dialog, one page: this device, link requests, devices (each connection has its own sync settings and layouts), recent changes. */
export function SyncDialog() {
  const [open, setOpen] = useState(false)
  const [choosing, setChoosing] = useState<string>()
  const s = useSync()
  useEffect(() => {
    const on = () => setOpen(true)
    window.addEventListener(SYNC_EVENT, on)
    return () => window.removeEventListener(SYNC_EVENT, on)
  }, [])
  // a link request from another device opens the dialog by itself
  useEffect(() => {
    if (s.pending.length > 0) setOpen(true)
  }, [s.pending.length])
  if (!open) return null
  const close = () => setOpen(false)
  const status = !s.hub
    ? 'No sync hub on this server. Start with pnpm dev:lan or pnpm preview:lan.'
    : s.elsewhere
      ? 'Sync is running in another tab of this browser'
      : !s.online
        ? 'Connecting...'
        : !s.sharing
          ? 'Sync is off'
          : s.peers.length === 0
            ? 'Waiting for another device'
            : s.peers.length + (s.peers.length === 1 ? ' device found' : ' devices found')
  return (
    <Modal
      title="Sync devices"
      growOnly
      onClose={close}
      width="w-[460px]"
      align="center"
      onOk={close}
      okLabel="Close"
    >
      <div className={'flex flex-col gap-5 text-xs max-md:gap-3 text-fg'}>
        <div className={'flex items-center gap-3 p-3 ' + box()}>
          <Avatar kind={MY_KIND} on={s.hub && s.online && s.sharing} />
          <div className="min-w-0 flex-1">
            <TextField
              dense
              aria-label="This device name"
              value={s.me.name}
              onChange={(e) => s.setName(e.target.value)}
            />
            <div className={'mt-1 text-[11px] text-muted'}>
              #{s.me.id.slice(0, 6)} · {status}
            </div>
          </div>
          <Toggle on={s.sharing} onChange={s.setSharing} label="Sync" />
        </div>

        {s.pending.map((p) => (
          <div key={p.id} className={box(true)}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3">
              <Avatar kind={s.peers.find((d) => d.id === p.id)?.kind ?? 'computer'} />
              <span className="min-w-[120px] flex-1">
                <b className="font-semibold text-fg">{p.name}</b> wants to connect
              </span>
              <button
                type="button"
                className={ghost}
                onClick={() => {
                  setChoosing(undefined)
                  s.decline(p.id)
                }}
              >
                No
              </button>
              {choosing !== p.id && (
                <button type="button" className={primary} onClick={() => setChoosing(p.id)}>
                  Allow
                </button>
              )}
            </div>
            {choosing === p.id && (
              <div className={'border-t border-border'}>
                <PeerSettings peer={p.id} />
                <div className="flex justify-end gap-2 px-3 pb-3">
                  <button type="button" className={ghost} onClick={() => setChoosing(undefined)}>
                    Back
                  </button>
                  <button
                    type="button"
                    className={primary}
                    onClick={() => {
                      setChoosing(undefined)
                      s.accept(p.id)
                    }}
                  >
                    Allow and sync
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}

        <div>
          <Heading>{s.peers.length === 0 ? 'Add your other device' : 'Devices'}</Heading>
          <ServerAddress />
          <Devices close={close} />
        </div>

        <YourLayouts />

        <div>
          <Heading>Recent changes</Heading>
          <Changes />
        </div>

        <div className={'grid grid-cols-2 gap-x-4 gap-y-2 p-3 ' + box()}>
          {PROMISES.map((p) => (
            <div key={p.title} className="flex items-start gap-2">
              <Icon name={p.icon} size={14} className="mt-0.5 shrink-0 text-accent" />
              <div className="min-w-0">
                <div className="font-semibold text-fg">{p.title}</div>
                <div className={'text-[11px] leading-4 text-muted'}>{p.text}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </Modal>
  )
}
