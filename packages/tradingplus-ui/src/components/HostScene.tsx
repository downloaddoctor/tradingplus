import type { ReactNode } from 'react'
import { useStore } from '../state/store'
import { SceneCanvas } from './SceneCanvas'

/**
 * The scene canvas for the whole chart column: main plot, both axes and every sub-pane are regions of it
 * (SceneRegionEl). Mount inside a positioned ancestor that wraps the chart area and the panes.
 * The top canvas exists only while a drawing is being dragged (store.drawingDrag), so the dragged
 * drawing repaints alone and an idle chart holds no extra canvas.
 */
export function HostScene({ children }: { children: ReactNode }) {
  const dragging = useStore((s) => s.drawingDrag)
  return (
    <SceneCanvas host top={dragging} className="z-[var(--z-chart-base)]">
      {children}
    </SceneCanvas>
  )
}
