import { Suspense, useEffect, useRef, useState } from 'react'
import { useStore } from '../state/store'
import { ImportDialog } from './lazyPanels'
import { ConfirmDialog } from './ConfirmDialog'
import { GHOST_BTN } from './Field'
import { Modal } from './Modal'
import { Icon } from './Icon'
import { Popup, PopupDivider, PopupEmpty, PopupHeader, PopupItem, PopupSection } from './Popup'

const EVENT = 'tradingplus:test-modal'
type Demo = 'confirm' | 'import' | 'full' | 'popup'
type Detail = Demo | 'all'

function shut(): void {
  useStore.getState().setCanvasSettingsOpen(false)
}

function openDemo(d: Detail): void {
  shut()
  window.setTimeout(() => window.dispatchEvent(new CustomEvent<Detail>(EVENT, { detail: d })), 0)
}

function openAlertEdit(): void {
  const st = useStore.getState()
  if (st.priceAlerts.length === 0) st.addPriceAlert(42800)
  const list = useStore.getState().priceAlerts
  st.setAlertEditId(list[list.length - 1].id)
}

function openIndicatorSettings(): void {
  const st = useStore.getState()
  if (st.indicators.length === 0) st.addIndicator('sma')
  const list = useStore.getState().indicators
  st.setIndicatorSettingsId(list[list.length - 1].id)
}

function openDrawingSettings(): void {
  const st = useStore.getState()
  if (st.drawings.length > 0) st.setDrawingSettingsId(st.drawings[0].id)
}

function openScriptInputs(): void {
  useStore.getState().setSettingsOpen(true)
}

/** Opens every modal at once (stacked) so they can be compared. */
function openAll(): void {
  shut()
  openAlertEdit()
  openIndicatorSettings()
  openDrawingSettings()
  openScriptInputs()
  openDemo('all')
}

/** Hosts the demo-only modals opened from Settings -> Testing. Mounted once in App.tsx. */
export function ModalGallery() {
  const [demos, setDemos] = useState<Demo[]>([])
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<Detail>).detail
      setDemos(d === 'all' ? ['confirm', 'import', 'full'] : [d])
    }
    window.addEventListener(EVENT, on)
    return () => window.removeEventListener(EVENT, on)
  }, [])
  const close = (d: Demo) => setDemos((l) => l.filter((x) => x !== d))
  return (
    <>
      {demos.includes('confirm') && (
        <ConfirmDialog
          title="Delete script"
          message="This is a demo of the confirm dialog."
          onConfirm={() => close('confirm')}
          onCancel={() => close('confirm')}
        />
      )}
      {demos.includes('import') && (
        <Suspense fallback={null}>
          <ImportDialog onImport={() => close('import')} canMerge onClose={() => close('import')} />
        </Suspense>
      )}
      {demos.includes('full') && (
        <Modal
          title="Modal (all parts)"
          onClose={() => close('full')}
          subtitle={<div className="py-2 text-xs text-muted">Optional sub header</div>}
          footerLeft={
            <button type="button" className={GHOST_BTN}>
              Template ▾
            </button>
          }
          onDefaults={() => close('full')}
          onCancel={() => close('full')}
          onOk={() => close('full')}
        >
          <p className="text-sm text-fg">Body content scrolls here.</p>
        </Modal>
      )}
    </>
  )
}

/** Static preview of every Popup part (header, sections, rows, hint, action, divider, empty) for Settings -> Testing. */
export function PopupGallery() {
  const [active, setActive] = useState('b')
  const [collapsed, setCollapsed] = useState(false)
  const [star, setStar] = useState(true)
  const [open, setOpen] = useState(false)
  const btnRef = useRef<HTMLButtonElement>(null)
  const noop = () => {}
  return (
    <div className="inline-block">
      <button ref={btnRef} type="button" onClick={() => setOpen((v) => !v)} className={GHOST_BTN}>
        Open popup list
      </button>
      {open && (
        <Popup onClose={() => setOpen(false)} anchorRef={btnRef} className="w-56 !p-0">
          <PopupHeader>
            <span>Header</span>
            <span className="text-[10px] font-normal text-muted">slot</span>
          </PopupHeader>
          <div className="p-1">
            <PopupSection>Section</PopupSection>
            {['a', 'b', 'c'].map((k) => (
              <PopupItem
                key={k}
                active={active === k}
                onClick={() => setActive(k)}
                hint={k === 'c' ? '2 on chart' : undefined}
              >
                {'Row ' + k.toUpperCase() + (active === k ? ' (active)' : '')}
              </PopupItem>
            ))}
            <PopupDivider />
            <PopupSection collapsed={collapsed} onToggle={() => setCollapsed((v) => !v)}>
              Collapsible
            </PopupSection>
            {!collapsed && (
              <PopupItem
                onClick={noop}
                icon={<Icon name="shapes" size={16} />}
                action={
                  <button
                    type="button"
                    onClick={() => setStar((v) => !v)}
                    className={
                      'cursor-pointer ' +
                      (star
                        ? 'text-warn'
                        : 'invisible text-muted hover:text-strong group-hover:visible')
                    }
                  >
                    <Icon name="star" size={14} fill={star ? 'currentColor' : 'none'} />
                  </button>
                }
              >
                Icon + action
              </PopupItem>
            )}
            <PopupDivider />
            <PopupEmpty>Empty state</PopupEmpty>
          </div>
        </Popup>
      )}
    </div>
  )
}

/** Buttons that open every modal so each can be inspected (Settings -> Testing page). */
export function TestDialogButtons() {
  const drawings = useStore((s) => s.drawings)
  const btn = (label: string, run: () => void, disabled?: boolean) => (
    <button
      type="button"
      disabled={disabled}
      onClick={run}
      className={GHOST_BTN + ' disabled:opacity-40'}
    >
      {label}
    </button>
  )
  return (
    <div className="flex flex-wrap gap-2">
      {btn('Open all modals', openAll)}
      {btn('Confirm', () => openDemo('confirm'))}
      {btn('Import data', () => openDemo('import'))}
      {btn('Modal (all parts)', () => openDemo('full'))}
      {btn('Alert edit', () => {
        shut()
        openAlertEdit()
      })}
      {btn('Indicator settings', () => {
        shut()
        openIndicatorSettings()
      })}
      {btn(
        'Drawing settings',
        () => {
          shut()
          openDrawingSettings()
        },
        drawings.length === 0
      )}
      {btn('Script inputs', () => {
        shut()
        openScriptInputs()
      })}
    </div>
  )
}
