import { lazy } from 'react'

// Rarely-open panels and dialogs load on first use, which keeps the first chunk small.
export const ImportDialog = lazy(() =>
  import('./ImportDialog').then((m) => ({ default: m.ImportDialog }))
)
export const InputsDialog = lazy(() =>
  import('./InputsDialog').then((m) => ({ default: m.InputsDialog }))
)
export const ObjectsPanel = lazy(() =>
  import('./ObjectsPanel').then((m) => ({ default: m.ObjectsPanel }))
)
export const AlertsPanel = lazy(() =>
  import('./AlertsPanel').then((m) => ({ default: m.AlertsPanel }))
)
export const McpPanel = lazy(() => import('./McpPanel').then((m) => ({ default: m.McpPanel })))
export const AiChat = lazy(() => import('./AiChat').then((m) => ({ default: m.AiChat })))
export const StrategyPanel = lazy(() =>
  import('./StrategyPanel').then((m) => ({ default: m.StrategyPanel }))
)
export const JournalPanel = lazy(() =>
  import('./JournalPanel').then((m) => ({ default: m.JournalPanel }))
)
export const ConsolePanel = lazy(() =>
  import('./ConsolePanel').then((m) => ({ default: m.ConsolePanel }))
)
