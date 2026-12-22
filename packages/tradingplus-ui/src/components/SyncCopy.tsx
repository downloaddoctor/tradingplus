import { useState } from 'react'
import { aiBackend } from '../ai/aiRuntime'
import { cancelCopy, copyCandles, copyModel, startCopy, useBulk } from '../sync/syncBulk'
import { ghost } from './syncUi'

/** Brings the other device's stored candles or AI model here, so they are not downloaded again. */
export function SyncCopy({ peer }: { peer: string }) {
  const job = useBulk()
  const [imported, setImported] = useState(false)
  const mine = job.peer === peer
  const candles = () =>
    void startCopy(peer, (signal, progress) => copyCandles(peer, imported, signal, progress))
  const model = () =>
    void startCopy(peer, async (signal, progress) => {
      const backend = await aiBackend()
      if (backend === 'none') return 'This browser cannot run the AI model.'
      return copyModel(peer, backend, signal, progress)
    })
  return (
    <div className="flex flex-col gap-2 p-3">
      <span className={'text-[10px] font-semibold uppercase tracking-wide text-muted'}>
        Copy from this device
      </span>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={ghost} disabled={job.busy} onClick={candles}>
          Candles
        </button>
        <button type="button" className={ghost} disabled={job.busy} onClick={model}>
          AI model
        </button>
        <label className="flex cursor-pointer items-center gap-2 text-[11px] text-muted">
          <input
            type="checkbox"
            className="op-check"
            checked={imported}
            disabled={job.busy}
            onChange={(e) => setImported(e.target.checked)}
          />
          Include imported files
        </label>
      </div>
      {mine && job.text && (
        <div role="status" className="flex items-center gap-2">
          <span className="min-w-0 flex-1 text-[11px] text-muted">{job.text}</span>
          {job.busy ? (
            <button type="button" className={ghost} onClick={cancelCopy}>
              Cancel
            </button>
          ) : (
            <button type="button" className={ghost} onClick={() => window.location.reload()}>
              Reload
            </button>
          )}
        </div>
      )}
    </div>
  )
}
