import { useState } from 'react'
import { Icon } from './Icon'
import { NewAccountFlow } from './NewAccountFlow'
import { Popup, PopupHeader, PopupSection } from './Popup'
import { useAccountItems } from './useAccountItems'
import { useAccountRows } from './useAccountRows'

/**
 * The Switch account menu: every demo, real and imported account, with settings, delete / log out and New.
 * Always mounted (it owns the dialogs); the popup shows while open. Shared by the TopBar pill and AccountPanel.
 */
export function AccountMenu({
  open,
  onClose,
  className,
  shown,
  ccy
}: {
  open: boolean
  onClose: () => void
  className?: string
  shown?: number
  ccy?: string
}) {
  const [adding, setAdding] = useState(false)
  const rows = useAccountRows(open)
  const accounts = useAccountItems(rows, onClose, shown)
  return (
    <>
      {open && (
        <Popup onClose={onClose} className={className}>
          <PopupHeader>
            Switch account
            <button
              type="button"
              onClick={() => {
                onClose()
                setAdding(true)
              }}
              className="flex items-center gap-1 rounded-md bg-accent px-2 py-1 text-[11px] text-on-accent hover:brightness-125"
            >
              <Icon name="plus" size={12} />
              New
            </button>
          </PopupHeader>
          <PopupSection>Accounts</PopupSection>
          <div className="flex flex-col gap-1">{rows.map(accounts.item)}</div>
        </Popup>
      )}
      {accounts.dialogs}
      {adding && <NewAccountFlow onClose={() => setAdding(false)} ccy={ccy} />}
    </>
  )
}
