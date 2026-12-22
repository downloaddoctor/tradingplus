import { useEffect, useState } from 'react'
import { listApis, onSessionExpired } from '@tradingplus/data-adapters'
import { BrokerLoginModal } from './BrokerLoginModal'
import { Modal } from './Modal'

/** Asks the user to log in again when any provider rejects the stored login (expired token); 'Log in' opens each provider's login popup in turn. */
export function SessionGate() {
  const [ids, setIds] = useState<string[]>([])
  const [queue, setQueue] = useState<string[]>([])
  useEffect(() => onSessionExpired((id) => setIds((l) => (l.includes(id) ? l : [...l, id]))), [])
  const names = ids.map((id) => listApis().find((a) => a.id === id)?.name ?? id)
  const close = () => setIds([])
  return (
    <>
      {ids.length > 0 && (
        <Modal
          title="Session expired"
          onClose={close}
          width="w-96"
          z="z-[var(--z-confirm)]"
          align="center"
          onCancel={close}
          onOk={() => {
            setQueue(ids)
            close()
          }}
          okLabel="Log in"
          enterOk
        >
          <p className="text-sm text-fg2">
            {names.join(', ')} {names.length > 1 ? 'logins have' : 'login has'} expired. Log in
            again to keep trading and see your balance and positions.
          </p>
        </Modal>
      )}
      {queue.length > 0 && (
        <BrokerLoginModal
          key={queue[0]}
          id={queue[0]}
          onClose={() => setQueue((q) => q.slice(1))}
        />
      )}
    </>
  )
}
