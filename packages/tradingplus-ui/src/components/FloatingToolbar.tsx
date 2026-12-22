import { Icon } from './Icon'
import { DragHandle } from './DragHandle'
import { useVerticalBar } from './useVerticalBar'
import { useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { useStore } from '../state/store'
import { TOOL_LABELS, TOOL_ICONS } from './toolMeta'

interface Dnd {
  from: number
  over: number
  after: boolean
}

/** Floating drawing-tool pill. Draggable from the grip on the left; tool buttons reorder by drag and drop. */
export function FloatingToolbar() {
  const tool = useStore((s) => s.tool)
  const setTool = useStore((s) => s.setTool)
  const clearAll = useStore((s) => s.clearAll)
  const favTools = useStore((s) => s.favTools)
  const reorderFavTools = useStore((s) => s.reorderFavTools)
  const favBarHidden = useStore((s) => s.favBarHidden)
  const replayOn = useStore((s) => s.replay.active || !!s.replay.picking)
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  const [dnd, setDnd] = useState<Dnd | null>(null)
  const dragRef = useRef<{ dx: number; dy: number } | null>(null)
  useVerticalBar(ref)

  const onGripDown = (e: ReactPointerEvent<HTMLSpanElement>) => {
    const el = ref.current
    const wrap = el?.parentElement
    if (!el || !wrap) return
    const wr = wrap.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    dragRef.current = { dx: e.clientX - r.left, dy: e.clientY - r.top }
    setPos({ x: r.left - wr.left, y: r.top - wr.top })
  }

  const onGripMove = (e: ReactPointerEvent<HTMLSpanElement>) => {
    const d = dragRef.current
    const el = ref.current
    const wrap = el?.parentElement
    if (!d || !el || !wrap) return
    const wr = wrap.getBoundingClientRect()
    const x = Math.min(
      Math.max(0, e.clientX - wr.left - d.dx),
      Math.max(0, wr.width - el.offsetWidth)
    )
    const y = Math.min(
      Math.max(0, e.clientY - wr.top - d.dy),
      Math.max(0, wr.height - el.offsetHeight)
    )
    setPos({ x, y })
  }

  const onGripUp = () => {
    dragRef.current = null
  }

  if (favBarHidden || replayOn || favTools.length === 0) return null

  return (
    <div
      ref={ref}
      className={
        'fav-bar max-md:w-max max-md:[&_button]:h-10 max-md:[&_button]:w-10 max-md:[&_button]:shrink-0 absolute z-[var(--z-toolbar)] flex items-center gap-0.5 rounded-md border border-border bg-bg/95 px-1 py-1 shadow-lg ' +
        (pos
          ? 'moved '
          : 'top-2 -translate-x-1/2 max-md:top-16 max-md:!left-1 max-md:!translate-x-0 max-md:max-w-[calc(100%-var(--price-w)-0.5rem)] max-md:overflow-x-auto no-scrollbar')
      }
      style={pos ? { left: pos.x, top: pos.y } : { left: 'calc(50% - var(--price-w) / 2)' }}
    >
      <DragHandle
        onStart={onGripDown}
        onMove={onGripMove}
        onEnd={onGripUp}
        className="max-md:sticky max-md:left-0 max-md:z-[var(--z-chart-base)] max-md:bg-bg"
      />
      {favTools.map((id, i) => {
        const mark =
          dnd && dnd.over === i && dnd.from !== i
            ? dnd.after
              ? ' shadow-[inset_-2px_0_0_var(--color-accent)]'
              : ' shadow-[inset_2px_0_0_var(--color-accent)]'
            : ''
        return (
          <button
            key={id}
            type="button"
            draggable
            title={
              TOOL_LABELS[id] + (i < 9 ? ' [Alt + ' + (i + 1) + ']' : '') + ': drag to reorder'
            }
            onClick={() => setTool(tool === id && window.innerWidth < 768 ? 'cursor' : id)}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'move'
              e.dataTransfer.setData('text/plain', id)
              setDnd({ from: i, over: i, after: false })
            }}
            onDragOver={(e) => {
              if (!dnd) return
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
              const r = e.currentTarget.getBoundingClientRect()
              const after = e.clientX > r.left + r.width / 2
              if (dnd.over !== i || dnd.after !== after) setDnd({ ...dnd, over: i, after })
            }}
            onDrop={(e) => {
              e.preventDefault()
              if (dnd) {
                let to = dnd.after ? i + 1 : i
                if (dnd.from < to) to--
                if (to !== dnd.from) reorderFavTools(dnd.from, to)
              }
              setDnd(null)
            }}
            onDragEnd={() => setDnd(null)}
            className={
              'icon-btn h-8 w-8 text-fg2 ' +
              (tool === id ? '!text-accent bg-accent/15 hover:bg-accent/25' : '') +
              (dnd && dnd.from === i ? ' opacity-40' : '') +
              mark
            }
          >
            <Icon name={TOOL_ICONS[id]} className="h-5 w-5" />
          </button>
        )
      })}
      <button
        type="button"
        title="Clear all drawings [Ctrl + Backspace]"
        onClick={clearAll}
        className="icon-btn h-8 w-8 text-fg"
      >
        <Icon name="trash-2" rail />
      </button>
    </div>
  )
}
