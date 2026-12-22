import { useRef } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { Icon } from './Icon'

interface DragHandleProps {
  // called once on pointer down: capture whatever the drag needs (start offsets, bounds)
  onStart: (e: ReactPointerEvent<HTMLSpanElement>) => void
  // called on every pointer move while dragging
  onMove: (e: ReactPointerEvent<HTMLSpanElement>) => void
  onEnd?: (e: ReactPointerEvent<HTMLSpanElement>) => void
  title?: string
  // extra classes (e.g. sticky positioning inside a scrolling bar)
  className?: string
}

/**
 * THE shared drag grip (same icon, size and hit area everywhere). It only owns the pointer plumbing
 * (capture, move, release); the caller decides what moving means via onStart/onMove/onEnd.
 */
export function DragHandle({
  onStart,
  onMove,
  onEnd,
  title = 'Drag to move',
  className = ''
}: DragHandleProps) {
  const active = useRef(false)
  return (
    <span
      title={title}
      aria-hidden="true"
      onPointerDown={(e) => {
        e.preventDefault()
        e.stopPropagation()
        e.currentTarget.setPointerCapture(e.pointerId)
        active.current = true
        onStart(e)
      }}
      onPointerMove={(e) => {
        if (active.current) onMove(e)
      }}
      onPointerUp={(e) => {
        if (!active.current) return
        active.current = false
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId)
        }
        onEnd?.(e)
      }}
      onPointerCancel={(e) => {
        if (!active.current) return
        active.current = false
        onEnd?.(e)
      }}
      className={
        'relative flex h-8 w-4 shrink-0 cursor-move before:absolute before:-inset-x-2 before:-inset-y-1 before:content-[""] max-md:before:-inset-x-3 max-md:before:-inset-y-0  touch-none select-none items-center justify-center text-muted hover:text-fg ' +
        className
      }
    >
      <Icon name="grip-vertical" size={16} />
    </span>
  )
}
