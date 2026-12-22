import { listApis } from '@tradingplus/data-adapters'
import { Flow } from './ConnectFlow'
import { Modal } from './Modal'
import { ProviderIcon } from './ProviderIcon'

/** The login popup of one broker (its own connect steps), opened from New account and from Data sources. */
export function BrokerLoginModal({ id, onClose }: { id: string; onClose: () => void }) {
  const api = listApis().find((a) => a.id === id)
  if (!api?.connect) return null
  const name = api.name ?? api.id
  return (
    <Modal
      title={'Log in to ' + name}
      onClose={onClose}
      width="w-96"
      align="center"
      z="z-[var(--z-login)]"
    >
      <div className="mb-3 flex items-center gap-3">
        <ProviderIcon id={api.id} name={name} size={36} />
        <p className="text-xs text-muted">
          The login stays on this device and the account is added to your account list.
        </p>
      </div>
      <Flow api={api} onDone={onClose} className="flex flex-col gap-2" />
    </Modal>
  )
}
