import { GHOST_BTN } from './Field'
import { useEffect, useState } from 'react'
import { useStore } from '../state/store'
import type { Drawing, DrawingStyle } from '../state/store'
import { TOOL_LABELS } from './toolMeta'
import { Popup, PopupDivider, PopupEmpty, PopupItem } from './Popup'
import { Modal } from './Modal'
import { TOOL_CAPS, defaultStyleFor, resolveStyle } from '../state/drawingStyle'
import { inputCls } from './drawingSettingsParts'
import type { Draft } from './drawingSettingsParts'
import { StyleTab } from './drawingStyleTab'
import { CoordsTab, TextTab, VisibilityTab } from './drawingOtherTabs'

type Tab = 'style' | 'text' | 'coords' | 'visibility'
export function DrawingSettings() {
  const id = useStore((s) => s.drawingSettingsId)
  const src = useStore((s) => s.drawings.find((d) => d.id === id))
  if (!id || !src) return null
  return <Dialog key={id} src={src} />
}

function Dialog({ src }: { src: Drawing }) {
  const tool = src.tool
  const caps = TOOL_CAPS[tool]
  const templates = useStore((s) => s.drawingTemplates)
  const saveTemplate = useStore((s) => s.saveTemplate)
  const reorderTemplate = useStore((s) => s.reorderTemplate)
  const deleteTemplate = useStore((s) => s.deleteTemplate)
  const commitDrawing = useStore((s) => s.commitDrawing)
  const close = () => useStore.getState().setDrawingSettingsId(null)

  const [tab, setTab] = useState<Tab>('style')
  const [menu, setMenu] = useState(false)
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')
  const [draft, setDraft] = useState<Draft>(() => ({
    ...src,
    points: src.points.map((p) => ({ ...p })),
    style: resolveStyle(src)
  }))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') useStore.getState().setDrawingSettingsId(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const st = draft.style
  const setStyle = (patch: Partial<DrawingStyle>) =>
    setDraft((d) => ({ ...d, style: { ...d.style, ...patch } }))
  const tpls = templates.filter((t) => t.tool === tool)

  const ok = () => {
    commitDrawing(src.id, draft)
    close()
  }

  const tabs: { id: Tab; label: string }[] = [
    { id: 'style', label: 'Style' },
    ...(caps.text ? [{ id: 'text' as Tab, label: 'Text' }] : []),
    { id: 'coords', label: 'Coordinates' },
    { id: 'visibility', label: 'Visibility' }
  ]

  const tabProps = { tool, draft, setDraft, setStyle }

  return (
    <Modal
      title={TOOL_LABELS[tool]}
      onClose={close}
      width="w-[28rem]"
      growOnly
      onCancel={close}
      onOk={ok}
      footerLeft={
        <div className="relative">
          <button type="button" onClick={() => setMenu((m) => !m)} className={GHOST_BTN}>
            Template ▾
          </button>
          {menu && (
            <Popup
              onClose={() => setMenu(false)}
              className="bottom-full start-0 z-[var(--z-chart-base)] mb-1 w-64"
            >
              {naming ? (
                <div className="flex items-center gap-1 p-1">
                  <input
                    autoFocus
                    value={name}
                    placeholder="Template name"
                    onChange={(e) => setName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        saveTemplate(tool, name, draft.color, st)
                        setName('')
                        setNaming(false)
                      }
                    }}
                    className={inputCls + ' min-w-0 flex-1'}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      saveTemplate(tool, name, draft.color, st)
                      setName('')
                      setNaming(false)
                    }}
                    className="rounded-md bg-accent px-2 py-1 text-xs text-on-accent"
                  >
                    Save
                  </button>
                </div>
              ) : (
                <PopupItem onClick={() => setNaming(true)}>Save as…</PopupItem>
              )}
              <PopupDivider />
              {tpls.length === 0 && <PopupEmpty>No saved templates</PopupEmpty>}
              {tpls.map((t, i) => (
                <PopupItem
                  key={t.id}
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData('text/plain', String(i))}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault()
                    reorderTemplate(tool, Number(e.dataTransfer.getData('text/plain')), i)
                  }}
                  onClick={() => {
                    setDraft((d) => ({
                      ...d,
                      color: t.color,
                      style: { ...defaultStyleFor(tool), ...structuredClone(t.style) }
                    }))
                    setMenu(false)
                  }}
                  hint={
                    i < 9 ? (
                      <span className="rounded-md border border-border bg-hover2 px-1.5 py-px text-[10px] font-medium text-fg">
                        {'Ctrl+' + (i + 1)}
                      </span>
                    ) : undefined
                  }
                  action={
                    <button
                      type="button"
                      title="Delete template"
                      onClick={() => deleteTemplate(t.id)}
                      className="cursor-pointer text-xs text-muted hover:text-down"
                    >
                      ✕
                    </button>
                  }
                >
                  <span className="min-w-0 truncate">{t.name}</span>
                </PopupItem>
              ))}
              <PopupDivider />
              <PopupItem
                onClick={() => {
                  setDraft((d) => ({ ...d, style: defaultStyleFor(tool) }))
                  setMenu(false)
                }}
              >
                Reset settings
              </PopupItem>
            </Popup>
          )}
        </div>
      }
      subtitle={
        <div className="flex gap-4">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={
                'border-b-2 pb-2 text-sm ' +
                (tab === t.id
                  ? 'border-strong text-strong'
                  : 'border-transparent text-muted hover:text-fg')
              }
            >
              {t.label}
            </button>
          ))}
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        {tab === 'style' && <StyleTab {...tabProps} />}
        {tab === 'text' && caps.text && <TextTab {...tabProps} />}
        {tab === 'coords' && <CoordsTab {...tabProps} />}
        {tab === 'visibility' && <VisibilityTab {...tabProps} />}
      </div>
    </Modal>
  )
}
