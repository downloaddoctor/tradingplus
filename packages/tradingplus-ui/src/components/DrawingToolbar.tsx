import { fieldFull } from './Field'
import { useRef, useState } from 'react'
import { useVerticalBar } from './useVerticalBar'
import type { ReactNode } from 'react'
import { useStore } from '../state/store'
import type { Drawing } from '../state/store'
import { Icon } from './Icon'
import { DragHandle } from './DragHandle'
import { createPortal } from 'react-dom'
import { ColorPopover, LineSample, flagsOf, lineOf } from './ColorPopover'
import { TOOL_CAPS, defaultStyleFor, resolveStyle } from '../state/drawingStyle'
import { Popup, PopupDivider, PopupEmpty, PopupItem } from './Popup'

const WIDTHS = [1, 2, 3, 4]
const DASH_ITEMS = [
  { id: 'solid' as const, label: 'Line', sample: '————' },
  { id: 'dashed' as const, label: 'Dashed line', sample: '- - - -' },
  { id: 'dotted' as const, label: 'Dotted line', sample: '· · · ·' }
]

function ColorPick({
  value,
  onChange,
  title,
  children
}: {
  value: string
  onChange: (v: string) => void
  title: string
  children: ReactNode
}) {
  return (
    <ColorPopover
      color={value}
      onColor={onChange}
      title={title}
      trigger={
        <>
          <span className="text-sm leading-none">{children}</span>
          <span className="mt-0.5 h-[3px] w-4 rounded-md" style={{ background: value }} />
        </>
      }
    />
  )
}

// Dragged offset is kept across selections so the pill stays where the user put it.
let savedOff = { x: 0, y: 0 }

/** Quick-edit pill, fixed on the chart like the favorites bar (draggable by its grip). */
export function DrawingToolbar({ d, x, y }: { d: Drawing; x: number; y: number }) {
  const updateDrawing = useStore((s) => s.updateDrawing)
  const updateStyle = useStore((s) => s.updateStyle)
  const toggleLocked = useStore((s) => s.toggleLocked)
  const toggleVisible = useStore((s) => s.toggleVisible)
  const removeDrawing = useStore((s) => s.removeDrawing)
  const addDrawing = useStore((s) => s.addDrawing)
  const saveTemplate = useStore((s) => s.saveTemplate)
  const reorderTemplate = useStore((s) => s.reorderTemplate)
  const setSettingsId = useStore((s) => s.setDrawingSettingsId)
  const templates = useStore((s) => s.drawingTemplates)
  const st = resolveStyle(d)
  const caps = TOOL_CAPS[d.tool]
  const [off, setOff] = useState(savedOff)
  const barRef = useRef<HTMLDivElement>(null)
  const tplRef = useRef<HTMLDivElement>(null)
  const widthRef = useRef<HTMLDivElement>(null)
  const dashRef = useRef<HTMLDivElement>(null)
  useVerticalBar(barRef)
  // phones: the bar starts at the top (stacked on the favorites bar), so menus open downward until it has been dragged low
  const upCls = off.y > 300 ? 'max-md:bottom-full max-md:top-auto max-md:mb-1' : ''
  const [menu, setMenu] = useState<'tpl' | 'more' | 'width' | 'dash' | null>(null)
  const tpls = templates.filter((t) => t.tool === d.tool)
  const [naming, setNaming] = useState(false)

  const cur = lineOf(st.dash, st.dot)
  const dropCls = 'start-0 top-full mt-1 ' + upCls
  const rowCls = 'h-8 gap-3 whitespace-nowrap'

  const dragRef = useRef<{ sx: number; sy: number } | null>(null)
  // free drag on every screen size, like the favorites bar
  const startDrag = (e: React.PointerEvent<HTMLSpanElement>) => {
    dragRef.current = { sx: e.clientX - off.x, sy: e.clientY - off.y }
  }
  const moveDrag = (e: React.PointerEvent<HTMLSpanElement>) => {
    const d = dragRef.current
    if (!d) return
    savedOff = { x: e.clientX - d.sx, y: e.clientY - d.sy }
    setOff(savedOff)
  }

  const btn = 'icon-btn h-8 w-8 text-fg2'
  const sep = <span className="mx-0.5 h-5 w-px bg-border" />
  const menuCls = 'start-0 top-full mt-1 w-52 ' + upCls

  const clone = () =>
    addDrawing({
      ...d,
      id: 'd' + Date.now().toString(36),
      points: d.points.map((p) => ({ ...p })),
      style: structuredClone(st)
    })
  const sheetRows: { icon: string; label: string; run: () => void }[] = [
    { icon: 'copy', label: 'Clone', run: clone },
    { icon: 'eye-off', label: 'Hide', run: () => toggleVisible(d.id) }
  ]
  const phone = window.matchMedia('(max-width: 767px)').matches

  return (
    <div
      ref={barRef}
      className="moved max-md:w-max max-md:max-w-[calc(100vw-0.5rem)] max-md:[&>span.w-px]:hidden max-md:[translate:var(--dx)_var(--dy)] max-md:[&_button]:min-h-10 max-md:[&_button]:min-w-10 max-md:!left-1 max-md:!right-auto max-md:!top-16 max-md:!bottom-auto max-md:!transform-none absolute z-[var(--z-toolbar-top)] flex items-center gap-0.5 rounded-lg border border-border bg-bg/95 px-2 py-1 shadow-lg max-md:px-1"
      style={{
        left: x + off.x,
        top: y + off.y,
        transform: 'translateX(-50%)',
        pointerEvents: 'auto',
        ...({ '--dx': off.x + 'px', '--dy': off.y + 'px' } as React.CSSProperties)
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <DragHandle
        title="Drag toolbar"
        onStart={startDrag}
        onMove={moveDrag}
        onEnd={() => (dragRef.current = null)}
      />
      <div className="relative" ref={tplRef}>
        <button
          type="button"
          title="Templates"
          onClick={() => setMenu(menu === 'tpl' ? null : 'tpl')}
          className={btn}
        >
          <Icon name="layout-grid" size={20} strokeWidth={1.8} />
        </button>
        {menu === 'tpl' && (
          <Popup
            onClose={() => setMenu(null)}
            anchorRef={phone ? tplRef : undefined}
            className={phone ? 'w-64' : menuCls}
          >
            {naming ? (
              <input
                autoFocus
                placeholder="Template name, then Enter"
                aria-label="Template name"
                className={fieldFull(true)}
                onBlur={() => setNaming(false)}
                onKeyDown={(e) => {
                  e.stopPropagation()
                  if (e.key === 'Escape') setNaming(false)
                  if (e.key !== 'Enter') return
                  const name = e.currentTarget.value.trim()
                  if (name) saveTemplate(d.tool, name, d.color, st)
                  setNaming(false)
                  setMenu(null)
                }}
              />
            ) : (
              <PopupItem onClick={() => setNaming(true)}>Save as template…</PopupItem>
            )}
            <div className="flex items-center justify-between px-2 py-1 text-[11px] text-muted">
              <span>Drag to reorder</span>
              <span className="rounded-md border border-border bg-hover2 px-1.5 py-px text-[10px] font-medium text-fg">
                Ctrl+0 reset
              </span>
            </div>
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
                  reorderTemplate(d.tool, Number(e.dataTransfer.getData('text/plain')), i)
                }}
                onClick={() => {
                  updateDrawing(d.id, (dd) => ({
                    ...dd,
                    color: t.color,
                    style: { ...defaultStyleFor(d.tool), ...structuredClone(t.style) }
                  }))
                  setMenu(null)
                }}
                hint={
                  i < 9 ? (
                    <span className="rounded-md border border-border bg-hover2 px-1.5 py-px text-[10px] font-medium text-fg">
                      {'Ctrl+' + (i + 1)}
                    </span>
                  ) : undefined
                }
              >
                <span className="min-w-0 truncate">{t.name}</span>
              </PopupItem>
            ))}
          </Popup>
        )}
      </div>
      {sep}
      {caps.line && (
        <ColorPick
          title="Line color"
          value={d.color}
          onChange={(v) => updateDrawing(d.id, (dd) => ({ ...dd, color: v }))}
        >
          <Icon name="pen-line" size={20} strokeWidth={1.8} />
        </ColorPick>
      )}
      {caps.fill && (
        <ColorPick
          title="Background color"
          value={st.fillColor ?? d.color}
          onChange={(v) => updateStyle(d.id, { fillColor: v, fill: true })}
        >
          <Icon name="paint-bucket" size={20} strokeWidth={1.8} />
        </ColorPick>
      )}
      {caps.text && (
        <ColorPick
          title="Text color"
          value={st.textColor ?? d.color}
          onChange={(v) => updateStyle(d.id, { textColor: v })}
        >
          <Icon name="type" size={20} strokeWidth={1.8} />
        </ColorPick>
      )}
      {caps.line && (
        <>
          <div className="relative" ref={widthRef}>
            <button
              type="button"
              title="Line width"
              onClick={() => setMenu(menu === 'width' ? null : 'width')}
              className="flex h-8 items-center gap-2 rounded-md px-2 text-xs text-fg hover:bg-border max-md:w-10 max-md:justify-center max-md:gap-0 max-md:px-0"
            >
              <span className="block w-5 bg-current max-md:hidden" style={{ height: st.width }} />
              {st.width}px
            </button>
            {menu === 'width' && (
              <Popup
                onClose={() => setMenu(null)}
                anchorRef={phone ? widthRef : undefined}
                className={dropCls}
              >
                {WIDTHS.map((w) => (
                  <PopupItem
                    key={w}
                    active={Math.round(st.width) === w}
                    className={rowCls}
                    onClick={() => {
                      updateStyle(d.id, { width: w })
                      setMenu(null)
                    }}
                  >
                    <span className="block w-5 bg-current" style={{ height: w }} />
                    {w}px
                  </PopupItem>
                ))}
              </Popup>
            )}
          </div>
          <div className="relative" ref={dashRef}>
            <button
              type="button"
              title="Line style"
              onClick={() => setMenu(menu === 'dash' ? null : 'dash')}
              className="icon-btn h-8 w-12 text-fg max-md:w-10"
            >
              <LineSample line={cur} color="currentColor" width={2} length={32} />
            </button>
            {menu === 'dash' && (
              <Popup
                onClose={() => setMenu(null)}
                anchorRef={phone ? dashRef : undefined}
                className={phone ? 'w-max min-w-36' : dropCls}
              >
                {DASH_ITEMS.map((it) => (
                  <PopupItem
                    key={it.id}
                    active={cur === it.id}
                    className={rowCls}
                    onClick={() => {
                      updateStyle(d.id, flagsOf(it.id))
                      setMenu(null)
                    }}
                  >
                    <LineSample line={it.id} color="currentColor" width={1.5} length={40} />
                    {it.label}
                  </PopupItem>
                ))}
              </Popup>
            )}
          </div>
        </>
      )}
      {sep}
      <button type="button" title="Settings" onClick={() => setSettingsId(d.id)} className={btn}>
        <Icon name="settings" size={20} strokeWidth={1.8} />
      </button>
      <button
        type="button"
        title={(d.locked ? 'Unlock' : 'Lock') + ' [Ctrl + L]'}
        onClick={() => toggleLocked(d.id)}
        className={btn}
      >
        <Icon name={d.locked ? 'lock' : 'unlock'} rail />
      </button>
      <button
        type="button"
        title="Delete [Del]"
        onClick={() => removeDrawing(d.id)}
        className={btn}
      >
        <Icon name="trash-2" rail />
      </button>
      <div className="relative">
        <button
          type="button"
          title="More"
          onClick={() => setMenu(menu === 'more' ? null : 'more')}
          className={btn}
        >
          ⋯
        </button>
        {menu === 'more' && !phone && (
          <Popup onClose={() => setMenu(null)} className={menuCls + ' left-auto end-0'}>
            <PopupItem
              onClick={() => {
                addDrawing({
                  ...d,
                  id: 'd' + Date.now().toString(36),
                  points: d.points.map((p) => ({ ...p })),
                  style: structuredClone(st)
                })
                setMenu(null)
              }}
            >
              Clone
            </PopupItem>
            <PopupItem
              onClick={() => {
                toggleVisible(d.id)
                setMenu(null)
              }}
            >
              Hide
            </PopupItem>
          </Popup>
        )}
        {menu === 'more' &&
          phone &&
          createPortal(
            <div
              className="fixed inset-0 z-[var(--z-sheet)] flex items-end op-scrim"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) setMenu(null)
              }}
            >
              <div
                role="dialog"
                aria-label="Drawing options"
                className="max-h-[75dvh] w-full overflow-auto rounded-t-2xl border-t border-border bg-bg op-shadow-sheet px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3"
              >
                {sheetRows.map((r) => (
                  <button
                    key={r.label}
                    type="button"
                    onClick={() => {
                      r.run()
                      setMenu(null)
                    }}
                    className="flex min-h-12 w-full items-center gap-3 px-1 text-start text-base text-fg"
                  >
                    <Icon name={r.icon} size={22} />
                    {r.label}
                  </button>
                ))}
              </div>
            </div>,
            document.body
          )}
      </div>
    </div>
  )
}
