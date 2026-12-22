import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTrading } from '../trading/trading'

type Panel =
  | 'console'
  | 'strategy'
  | 'mcp'
  | 'ai'
  | 'accounts'
  | 'watchlist'
  | 'alerts'
  | 'objects'
  | 'journal'

const TITLES: Record<Panel, string> = {
  console: 'Script editor',
  strategy: 'Strategy report',
  mcp: 'MCP',
  ai: 'AI chat',
  accounts: 'Accounts',
  watchlist: 'Watchlist',
  alerts: 'Alerts',
  objects: 'Object tree',
  journal: 'Journal'
}

// Side-column dock: at most one side panel is open. The order panel (trading draft for the symbol)
// shares the column, so it counts as one of them.
export function useSidePanels(symbolName: string) {
  const [panel, setPanel] = useState<Panel | null>(() =>
    new URLSearchParams(window.location.search).has('mcp') ? 'mcp' : null
  )
  const orderOpen = useTrading((s) => s.draft?.sym === symbolName)
  const [orderDock, setOrderDock] = useState<HTMLDivElement | null>(null)
  // the order panel covers Accounts (which returns when it closes) and closes any other panel
  const active = orderOpen ? null : panel
  useEffect(() => {
    if (orderOpen) setPanel((p) => (p === 'accounts' ? p : null))
  }, [orderOpen])
  // opening a panel closes the order panel
  const show = useCallback((next: Panel | null) => {
    if (next) useTrading.getState().setDraft(null)
    setPanel(next)
  }, [])
  // stable toggles (read the open panel from a ref), so the memoized rails and phone nav skip pan frames
  const activeRef = useRef(active)
  activeRef.current = active
  const toggles = useMemo(() => {
    const t = (next: Panel) => () => show(activeRef.current === next ? null : next)
    return {
      watchlist: t('watchlist'),
      alerts: t('alerts'),
      journal: t('journal'),
      strategy: t('strategy'),
      objects: t('objects'),
      console: t('console'),
      mcp: t('mcp'),
      ai: t('ai'),
      accounts: t('accounts')
    }
  }, [show])

  const consoleOpen = active === 'console'
  // Console loads on first open, then stays mounted (hidden) so its state survives toggling.
  const consoleMountedRef = useRef(false)
  if (consoleOpen) consoleMountedRef.current = true
  useEffect(() => {
    const open = () => show('console')
    window.addEventListener('tradingplus:open-console', open)
    return () => window.removeEventListener('tradingplus:open-console', open)
  }, [show])
  const onEditAlerts = useCallback(() => show('alerts'), [show])
  // a first report opens by itself only when the column is free, so it never replaces the editor
  const openStrategy = () => {
    if (!orderOpen) setPanel((p) => p ?? 'strategy')
  }

  const objectsOpen = active === 'objects'
  const alertsOpen = active === 'alerts'
  const journalOpen = active === 'journal'
  const accountsOpen = active === 'accounts'
  const mcpOpen = active === 'mcp'
  const aiOpen = active === 'ai'
  useEffect(() => {
    const close = () => setPanel((p) => (p === 'ai' ? null : p))
    window.addEventListener('tradingplus:close-ai', close)
    return () => window.removeEventListener('tradingplus:close-ai', close)
  }, [])
  const strategyOpen = active === 'strategy'
  const watchlistOpen = active === 'watchlist'

  const rail = useMemo(
    () => ({
      symbol: symbolName,
      watchlistOpen,
      alertsOpen,
      journalOpen,
      strategyOpen,
      objectsOpen,
      consoleOpen,
      mcpOpen,
      aiOpen,
      accountsOpen,
      orderOpen,
      onToggleAi: toggles.ai,
      onToggleWatchlist: toggles.watchlist,
      onToggleAlerts: toggles.alerts,
      onToggleJournal: toggles.journal,
      onToggleStrategy: toggles.strategy,
      onToggleObjects: toggles.objects,
      onToggleConsole: toggles.console,
      onToggleMcp: toggles.mcp,
      onToggleAccounts: toggles.accounts
    }),
    [
      symbolName,
      watchlistOpen,
      alertsOpen,
      journalOpen,
      strategyOpen,
      objectsOpen,
      consoleOpen,
      mcpOpen,
      aiOpen,
      accountsOpen,
      orderOpen,
      toggles
    ]
  )
  const panelTitle = orderOpen ? 'Order panel' : panel ? TITLES[panel] : ''
  const closePanels = useCallback(() => {
    setPanel(null)
    useTrading.getState().setDraft(null)
  }, [])

  return {
    consoleOpen,
    consoleMountedRef,
    objectsOpen,
    alertsOpen,
    journalOpen,
    accountsOpen,
    mcpOpen,
    aiOpen,
    strategyOpen,
    watchlistOpen,
    openStrategy,
    orderOpen,
    orderDock,
    setOrderDock,
    onEditAlerts,
    rail,
    panelTitle,
    closePanels
  }
}
