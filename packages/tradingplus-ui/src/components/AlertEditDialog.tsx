import { DateField, fieldFull, GHOST_BTN } from './Field'
import { Modal } from './Modal'
import { useEffect, useState } from 'react'
import { useStore } from '../state/store'
import type { PriceAlert } from '../state/store'
import { COND_LABELS, COND_LIST, alertMessage } from '../alerts/priceAlertMeta'
import type { AlertCond, AlertTrigger } from '../alerts/priceAlertMeta'
import { Icon } from './Icon'
import { Dropdown } from './Dropdown'
import { instrumentLabel } from '@tradingplus/data-adapters'
import { fmtDateTime as fmtDate } from '../trading/format'

const TRIGGERS: { id: AlertTrigger; label: string; desc: string }[] = [
  { id: 'once', label: 'Once only', desc: 'Triggers once when condition is met' },
  { id: 'every', label: 'Every time', desc: 'Triggers once per minute while condition remains met' }
]

function toLocal(ms: number | undefined): string {
  if (!ms) return ''
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60000)
  return d.toISOString().slice(0, 16)
}

type ExpMode = 'none' | 'day' | 'week' | 'month' | 'custom'

function presetMs(mode: ExpMode): number | undefined {
  const d = new Date()
  if (mode === 'day') {
    d.setHours(23, 59, 0, 0)
    return d.getTime()
  }
  if (mode === 'week') return Date.now() + 7 * 86400000
  if (mode === 'month') {
    d.setMonth(d.getMonth() + 1)
    return d.getTime()
  }
  return undefined
}

const calendarIcon = (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <rect x="3" y="4" width="18" height="18" rx="2" />
    <path d="M16 2v4M8 2v4M3 10h18" />
  </svg>
)

const field = fieldFull()

function Form({ alert }: { alert: PriceAlert }) {
  const [cond, setCond] = useState<AlertCond>(alert.cond ?? 'cross')
  const [price, setPrice] = useState(String(Number(alert.price.toPrecision(8))))
  const [trigger, setTrigger] = useState<AlertTrigger>(alert.trigger ?? 'once')
  const [expires, setExpires] = useState(toLocal(alert.expires))
  const [expMode, setExpMode] = useState<ExpMode>(alert.expires ? 'custom' : 'none')
  const pickExp = (m: ExpMode) => {
    setExpMode(m)
    if (m === 'none') setExpires('')
    else if (m === 'custom') setExpires((cur) => cur || toLocal(Date.now() + 86400000))
    else setExpires(toLocal(presetMs(m)))
  }
  const expHint = (m: ExpMode) => {
    if (m === 'none') return "Won't expire"
    if (m === 'custom') return calendarIcon
    return fmtDate(presetMs(m) as number)
  }
  const expOptions = (
    [
      ['none', 'Open-ended'],
      ['day', 'End of day'],
      ['week', '1 week'],
      ['month', '1 month'],
      ['custom', 'Custom date']
    ] as [ExpMode, string][]
  ).map(([value, label]) => ({ value: value as string, label, hint: expHint(value) }))
  const [message, setMessage] = useState(alert.message ?? '')
  const [name, setName] = useState(alert.name ?? '')
  const [view, setView] = useState<'main' | 'message'>('main')

  const close = () => useStore.getState().setAlertEditId(null)
  const draft = { symbol: alert.symbol, price: Number(price) || alert.price, cond, message }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (view === 'message') setView('main')
      else useStore.getState().setAlertEditId(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [view])

  const save = () => {
    const p = Number(price)
    if (!(p > 0)) return
    const t = expires ? new Date(expires).getTime() : undefined
    useStore.getState().patchPriceAlert(alert.id, {
      price: p,
      cond,
      trigger,
      expires: t && Number.isFinite(t) ? t : undefined,
      message: message.trim() || undefined,
      name: name.trim() || undefined
    })
    close()
  }

  return (
    <>
      {view === 'main' ? (
        <Modal
          title={'Edit alert on ' + instrumentLabel(alert.symbol)}
          onClose={close}
          width="w-[420px]"
          align="center"
          growOnly
          z="z-[var(--z-modal)]"
          footerLeft={
            <button
              type="button"
              title="Delete alert"
              aria-label="Delete alert"
              onClick={() => {
                useStore.getState().removePriceAlert(alert.id)
                close()
              }}
              className="rounded-lg border border-down p-2 text-down hover:bg-down/10"
            >
              <Icon name="trash-2" size={16} />
            </button>
          }
          onCancel={close}
          onOk={save}
          okLabel="Save"
        >
          <div className="grid grid-cols-[96px_1fr] items-start gap-x-3 gap-y-3 text-sm text-fg">
            <span className="pt-2 text-fg2">Condition</span>
            <div className="flex flex-col gap-2">
              <div className="rounded-lg border border-border px-3 py-2 text-strong">Price</div>
              <Dropdown
                value={cond as string}
                onChange={(v) => setCond(v as AlertCond)}
                options={COND_LIST.map((c) => ({ value: c as string, label: COND_LABELS[c] }))}
                className="w-full"
                variant="field"
              />
              <input
                type="number"
                step="any"
                aria-label="Alert price"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                className={field}
              />
            </div>

            <span className="pt-2 text-fg2">Trigger</span>
            <Dropdown
              value={trigger as string}
              onChange={(v) => setTrigger(v as AlertTrigger)}
              options={TRIGGERS.map((t) => ({
                value: t.id as string,
                label: t.label,
                desc: t.desc
              }))}
              className="w-full"
              variant="field"
              menuWidth={300}
            />

            <span className="pt-2 text-fg2">Expiration</span>
            <div className="flex flex-col gap-2">
              <Dropdown
                value={expMode as string}
                onChange={(v) => pickExp(v as ExpMode)}
                options={expOptions}
                className="w-full"
                variant="field"
                menuWidth={300}
              />
              {expMode === 'custom' && (
                <DateField value={expires} onChange={setExpires} className="w-full" />
              )}
            </div>

            <span className="pt-2 text-fg2">Message</span>
            <button
              type="button"
              className="flex items-center justify-between py-2 text-left text-strong"
              onClick={() => setView('message')}
            >
              <span className="truncate">{alertMessage(draft)}</span>
              <span className="ms-2 text-muted">›</span>
            </button>
          </div>
        </Modal>
      ) : (
        <Modal
          title="Edit message"
          onClose={close}
          width="w-[420px]"
          align="center"
          growOnly
          z="z-[var(--z-modal)]"
          footerLeft={
            <button type="button" onClick={() => setView('main')} className={GHOST_BTN}>
              ‹ Back
            </button>
          }
          onOk={() => setView('main')}
          okLabel="Apply"
        >
          <label className="block text-xs text-fg2">Alert name</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={field + ' mt-1'}
          />
          <label className="mt-4 block text-xs text-fg2">Message</label>
          <textarea
            value={message}
            placeholder={alertMessage({ ...draft, message: '' })}
            onChange={(e) => setMessage(e.target.value)}
            className={field + ' mt-1 !h-40 resize-none py-2'}
          />
        </Modal>
      )}
    </>
  )
}

/** Edit modal for a price alert (store.alertEditId); changes apply on Save. */
export function AlertEditDialog() {
  const id = useStore((s) => s.alertEditId)
  const alert = useStore((s) => s.priceAlerts.find((a) => a.id === id))
  if (!id || !alert) return null
  return <Form key={id} alert={alert} />
}
