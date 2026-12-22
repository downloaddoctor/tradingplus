import { useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './Icon'
import { ConfirmDialog } from './ConfirmDialog'
import { fieldCls, TextField } from './Field'
import { Popup, PopupDivider, PopupItem, PopupSection } from './Popup'
import { useLayouts } from '../chart/layoutManager'
import { TemplateDialog } from './lazyDialogs'
import { SectionRows, layoutRows } from './SectionRows'
import { useStore } from '../state/store'
import { SMALL_BTN } from './uniform'

const ACTION_BTN =
  'invisible cursor-pointer text-muted hover:text-strong group-hover:visible max-md:visible'

/** TopBar layout switcher: each layout keeps its own drawings (per symbol) and indicators; a new one starts empty. */
export function LayoutMenu({ block = false }: { block?: boolean }) {
  // block = full-width phone trigger: the list is portaled so the sheet cannot clip it, and dialogs sit above the sheet
  const btnRef = useRef<HTMLButtonElement>(null)
  const overlay = (node: ReactNode) =>
    block
      ? createPortal(<div className="relative z-[var(--z-modal)]">{node}</div>, document.body)
      : node
  const ready = useLayouts((s) => s.ready)
  const active = useLayouts((s) => s.active)
  const list = useLayouts((s) => s.list)
  const create = useLayouts((s) => s.create)
  const switchTo = useLayouts((s) => s.switchTo)
  const remove = useLayouts((s) => s.remove)
  const rename = useLayouts((s) => s.rename)
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [del, setDel] = useState<string | null>(null)
  const [editId, setEditId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [tplOpen, setTplOpen] = useState(false)
  const current = list.find((l) => l.id === active)
  const add = () => {
    create(name)
    setName('')
    setOpen(false)
  }
  const commit = () => {
    if (editId) rename(editId, editName)
    setEditId(null)
  }
  return (
    <div className="relative">
      <button
        ref={btnRef}
        type="button"
        title={'Layout: ' + (current?.name ?? '') + ' (drawings and indicators)'}
        aria-label="Layout"
        disabled={!ready}
        onClick={() => {
          setOpen((v) => !v)
          setEditId(null)
        }}
        className={
          block
            ? fieldCls() +
              ' flex !h-11 w-full items-center justify-between gap-2 text-start disabled:opacity-40'
            : 'flex h-7 items-center gap-1.5 rounded-md border border-border px-2 text-xs text-fg hover:bg-border disabled:opacity-40 ' +
              (open ? 'bg-border' : '')
        }
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <Icon name="layout-dashboard" size={16} className="shrink-0" />
          <span className={'min-w-0 truncate' + (block ? '' : ' max-w-28')}>
            {current?.name ?? 'Layout'}
          </span>
        </span>
        <Icon name="chevron-down" rail="xs" />
      </button>
      {open && (
        <Popup
          onClose={() => setOpen(false)}
          anchorRef={block ? btnRef : undefined}
          width={block ? window.innerWidth - 24 : undefined}
          className={
            block ? 'w-[calc(100vw-1.5rem)]' : 'start-0 top-full z-[var(--z-menu)] mt-1 w-60'
          }
        >
          <PopupSection>Switch layout</PopupSection>
          {list.map((l) =>
            editId === l.id ? (
              <div key={l.id} className="px-2 py-1">
                <TextField
                  dense
                  autoFocus
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  onBlur={commit}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commit()
                    else if (e.key === 'Escape') {
                      e.stopPropagation()
                      setEditId(null)
                    }
                  }}
                  className="w-full"
                />
              </div>
            ) : (
              <PopupItem
                key={l.id}
                active={l.id === active}
                className="max-md:min-h-11 max-md:!pe-16"
                onClick={() => {
                  switchTo(l.id)
                  setOpen(false)
                }}
                action={
                  <span className="flex items-center gap-2">
                    <button
                      type="button"
                      title="Rename layout"
                      onClick={(e) => {
                        e.stopPropagation()
                        setEditName(l.name)
                        setEditId(l.id)
                      }}
                      className={ACTION_BTN}
                    >
                      <Icon name="pencil" size={14} />
                    </button>
                    <button
                      type="button"
                      title={
                        list.length > 1 ? 'Delete layout' : 'The last layout cannot be deleted'
                      }
                      disabled={list.length <= 1}
                      onClick={(e) => {
                        e.stopPropagation()
                        setOpen(false)
                        setDel(l.id)
                      }}
                      className={ACTION_BTN + ' disabled:cursor-not-allowed disabled:opacity-40'}
                    >
                      <Icon name="trash-2" size={14} />
                    </button>
                  </span>
                }
              >
                <span className="min-w-0 truncate">{l.name}</span>
              </PopupItem>
            )
          )}
          <PopupDivider />
          <PopupSection>New empty layout</PopupSection>
          <div className="flex items-center gap-1 px-2 pb-1">
            <TextField
              dense
              value={name}
              placeholder={'Layout ' + (list.length + 1)}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') add()
              }}
              className="min-w-0 flex-1"
            />
            <button type="button" onClick={add} className={'h-7 ' + SMALL_BTN}>
              Create
            </button>
          </div>
          <PopupDivider />
          <PopupItem
            onClick={() => {
              setOpen(false)
              setTplOpen(true)
            }}
          >
            Export / import template...
          </PopupItem>
        </Popup>
      )}
      {tplOpen && overlay(<TemplateDialog onClose={() => setTplOpen(false)} />)}
      {del &&
        overlay(
          <ConfirmDialog
            title="Delete layout"
            message={
              'Delete layout "' +
              (list.find((l) => l.id === del)?.name ?? '') +
              '"? This permanently removes:'
            }
            details={<LayoutDetails id={del} />}
            width="w-[30rem]"
            onConfirm={() => {
              remove(del)
              setDel(null)
            }}
            onCancel={() => setDel(null)}
          />
        )}
    </div>
  )
}

/** What deleting a layout removes, as the same rows the template dialog shows. */
function LayoutDetails({ id }: { id: string }) {
  const layout = useLayouts((s) => s.list.find((l) => l.id === id))
  const isActive = useLayouts((s) => s.active === id)
  const bySymbol = useStore((s) => s.drawingsBySymbol)
  const chartSymbol = useStore((s) => s.chartSymbol)
  const liveDrawings = useStore((s) => s.drawings)
  const liveInds = useStore((s) => s.indicators)
  const liveScripts = useStore((s) => s.scriptIndicators)
  if (!layout) return null
  const drawings = isActive
    ? chartSymbol
      ? { ...bySymbol, [chartSymbol]: liveDrawings }
      : bySymbol
    : layout.drawings
  const rows = layoutRows(
    drawings,
    isActive ? liveInds : layout.indicators,
    isActive ? liveScripts : layout.scriptIndicators
  )
  return (
    <div className="scroll-area mt-3 max-h-64 overflow-auto">
      {rows.length === 0 ? (
        <p className="px-2 py-1.5 text-xs text-muted">The layout is empty.</p>
      ) : (
        <SectionRows rows={rows} />
      )}
    </div>
  )
}
