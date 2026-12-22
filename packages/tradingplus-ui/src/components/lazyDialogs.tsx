import { Suspense, lazy, useRef } from 'react'
import type { ComponentProps } from 'react'
import { useStore } from '../state/store'

/** Window event fired by the right rail data button; TopBar opens the Data sources dialog. */
export const DATA_SOURCES_EVENT = 'tradingplus:data-sources'

// Dialogs stay out of the first chunk: each one is fetched and parsed on first use.
// The wrappers keep the original names and props, so callers only differ by import path.

const loadSymbolSearch = () => import('./SymbolSearch').then((m) => ({ default: m.SymbolSearch }))
const SymbolSearchLazy = lazy(loadSymbolSearch)
const DataDialogLazy = lazy(() => import('./DataDialog').then((m) => ({ default: m.DataDialog })))
const DrawingSettingsLazy = lazy(() =>
  import('./DrawingSettings').then((m) => ({ default: m.DrawingSettings }))
)
const IndicatorSettingsLazy = lazy(() =>
  import('./IndicatorSettings').then((m) => ({ default: m.IndicatorSettings }))
)
const AlertEditDialogLazy = lazy(() =>
  import('./AlertEditDialog').then((m) => ({ default: m.AlertEditDialog }))
)
const CanvasSettingsLazy = lazy(() =>
  import('./CanvasSettingsDialog').then((m) => ({ default: m.CanvasSettingsDialog }))
)
const TemplateDialogLazy = lazy(() =>
  import('./TemplateDialog').then((m) => ({ default: m.TemplateDialog }))
)
const ModalGalleryLazy = lazy(() =>
  import('./ModalGallery').then((m) => ({ default: m.ModalGallery }))
)

// Type-to-search drops keys typed while the chunk loads, so warm it up shortly after start.
if (typeof window !== 'undefined') window.setTimeout(() => void loadSymbolSearch(), 3000)

export function SymbolSearch(props: ComponentProps<typeof SymbolSearchLazy>) {
  return (
    <Suspense fallback={null}>
      <SymbolSearchLazy {...props} />
    </Suspense>
  )
}

export function DataDialog(props: ComponentProps<typeof DataDialogLazy>) {
  return (
    <Suspense fallback={null}>
      <DataDialogLazy {...props} />
    </Suspense>
  )
}

export function TemplateDialog(props: ComponentProps<typeof TemplateDialogLazy>) {
  return (
    <Suspense fallback={null}>
      <TemplateDialogLazy {...props} />
    </Suspense>
  )
}

export function DrawingSettings() {
  const open = useStore((s) => s.drawingSettingsId !== null)
  return open ? (
    <Suspense fallback={null}>
      <DrawingSettingsLazy />
    </Suspense>
  ) : null
}

export function IndicatorSettings() {
  const open = useStore((s) => s.indicatorSettingsId !== null)
  return open ? (
    <Suspense fallback={null}>
      <IndicatorSettingsLazy />
    </Suspense>
  ) : null
}

export function AlertEditDialog() {
  const open = useStore((s) => s.alertEditId !== null)
  return open ? (
    <Suspense fallback={null}>
      <AlertEditDialogLazy />
    </Suspense>
  ) : null
}

/** Settings modal plus its Testing-page demo host; stays mounted after first open (keeps the page). */
export function CanvasSettingsDialog(props: ComponentProps<typeof CanvasSettingsLazy>) {
  const open = useStore((s) => s.canvasSettingsOpen)
  const used = useRef(false)
  if (open) used.current = true
  if (!used.current) return null
  return (
    <Suspense fallback={null}>
      <ModalGalleryLazy />
      <CanvasSettingsLazy {...props} />
    </Suspense>
  )
}
