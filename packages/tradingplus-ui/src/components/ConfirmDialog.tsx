import type { ReactNode } from 'react'
import { Modal } from './Modal'

interface ConfirmDialogProps {
  title: string
  message: string
  details?: ReactNode
  width?: string
  confirmLabel?: string
  onConfirm: () => void
  onCancel: () => void
}

/** Small modal asking to confirm a destructive action; Esc cancels, Enter confirms. */
export function ConfirmDialog({
  title,
  message,
  details,
  width = 'w-96',
  confirmLabel = 'Delete',
  onConfirm,
  onCancel
}: ConfirmDialogProps) {
  return (
    <Modal
      title={title}
      onClose={onCancel}
      width={width}
      z="z-[var(--z-confirm)]"
      align="center"
      onCancel={onCancel}
      onOk={onConfirm}
      okLabel={confirmLabel}
      danger
      enterOk
    >
      <p className="text-sm text-fg2">{message}</p>
      {details}
    </Modal>
  )
}
