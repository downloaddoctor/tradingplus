import { Icon } from './Icon'
import { Fragment, useState } from 'react'
import { railBtn } from './railStyle'
import { ProxyDot } from './ProxyDot'
import { DATA_SOURCES_EVENT } from './lazyDialogs'
import { SHORTCUTS_EVENT, SYNC_EVENT } from './viewEvents'
import { SyncBadge } from './SyncBadge'
import { useSync } from '../sync/sync'
import { useStore } from '../state/store'
import { revealTheme } from '../theme/themeReveal'
import { refreshSplitsNow } from '../trading/splits'
import { symKey } from '../trading/orders'
import { useOrders } from '../trading/ordersStore'
import { firePriceToast } from './AlertToasts'

// theme and shortcuts buttons: full foreground colour (the other rail buttons are muted until active)
const FG_BTN = 'icon-btn h-9 w-9 text-fg transition-colors max-md:shrink-0'

interface RightRailProps {
  watchlistOpen: boolean
  alertsOpen: boolean
  journalOpen: boolean
  onToggleJournal: () => void
  accountsOpen: boolean
  symbol: string
  onToggleAccounts: () => void
  objectsOpen: boolean
  consoleOpen: boolean
  strategyOpen: boolean
  mcpOpen: boolean
  aiOpen: boolean
  onToggleAi: () => void
  onToggleStrategy: () => void
  onToggleWatchlist: () => void
  onToggleAlerts: () => void
  onToggleObjects: () => void
  onToggleConsole: () => void
  onToggleMcp: () => void
}

interface RailItem {
  title: string
  icon: string
  on: boolean
  click: () => void
}

/** Slim icon rail on the far right that toggles the side panels. Watchlist / Object Tree / Alerts are one exclusive group. */
export function RightRail({
  watchlistOpen,
  alertsOpen,
  journalOpen,
  onToggleJournal,
  accountsOpen,
  symbol,
  onToggleAccounts,
  objectsOpen,
  consoleOpen,
  strategyOpen,
  mcpOpen,
  aiOpen,
  onToggleAi,
  onToggleStrategy,
  onToggleWatchlist,
  onToggleAlerts,
  onToggleObjects,
  onToggleConsole,
  onToggleMcp
}: RightRailProps) {
  const chartSym = symKey(symbol.slice(symbol.indexOf(':') + 1))
  const hasOrders = useOrders((s) => s.orders.some((o) => o.sym === chartSym))
  const [checking, setChecking] = useState(false)
  const theme = useStore((s) => s.theme)
  const setTheme = useStore((s) => s.setTheme)
  const syncLive = useSync((s) => s.sharing && s.links.length > 0)
  const syncHubOn = useSync((s) => s.hub)
  const groups: RailItem[][] = [
    [
      { title: 'Watchlist', icon: 'list', on: watchlistOpen, click: onToggleWatchlist },
      { title: 'Object Tree', icon: 'panel-right', on: objectsOpen, click: onToggleObjects },
      { title: 'Alerts', icon: 'bell', on: alertsOpen, click: onToggleAlerts },
      { title: 'Journal', icon: 'notebook-pen', on: journalOpen, click: onToggleJournal }
    ],
    [{ title: 'Strategy report', icon: 'trending-up', on: strategyOpen, click: onToggleStrategy }],
    [
      { title: 'Script editor', icon: 'terminal', on: consoleOpen, click: onToggleConsole },
      { title: 'AI chat', icon: 'sparkles', on: aiOpen, click: onToggleAi },
      { title: 'MCP tools and calls', icon: 'zap', on: mcpOpen, click: onToggleMcp }
    ],
    [{ title: 'Accounts', icon: 'wallet', on: accountsOpen, click: onToggleAccounts }]
  ]
  return (
    <aside className="flex w-11 shrink-0 flex-col items-center gap-0.5 border-s border-border bg-bg py-1 max-md:order-3 max-md:h-[calc(2.75rem+env(safe-area-inset-bottom))] max-md:w-full max-md:flex-row max-md:overflow-x-auto max-md:border-s-0 max-md:border-t max-md:px-1 max-md:py-0 max-md:pb-[env(safe-area-inset-bottom)]">
      {groups.map((g, gi) => (
        <Fragment key={gi}>
          {gi > 0 && (
            <div className="my-1 h-px w-6 bg-border max-md:mx-1 max-md:my-0 max-md:h-6 max-md:w-px" />
          )}
          {g.map((it) => (
            <button
              key={it.title}
              type="button"
              title={it.title}
              onClick={it.click}
              className={railBtn(it.on, 'end')}
            >
              <Icon name={it.icon} rail />
            </button>
          ))}
        </Fragment>
      ))}
      <div className="mt-auto flex flex-col items-center gap-0.5 max-md:ms-auto max-md:mt-0 max-md:flex-row">
        {hasOrders && (
          <button
            type="button"
            title="Check this symbol for new splits"
            aria-label="Check splits"
            disabled={checking}
            onClick={() => {
              setChecking(true)
              void refreshSplitsNow(chartSym)
                .then((added) =>
                  firePriceToast(
                    chartSym +
                      (added === null
                        ? ': could not check splits'
                        : added > 0
                          ? ': ' + added + ' new split' + (added > 1 ? 's' : '') + ' found'
                          : ': no new split'),
                    chartSym,
                    'alert',
                    {
                      head: 'Split check',
                      note:
                        added === null
                          ? 'Could not check splits'
                          : added > 0
                            ? added + ' new split' + (added > 1 ? 's' : '') + ' found'
                            : 'No new split'
                    }
                  )
                )
                .finally(() => setChecking(false))
            }}
            className={FG_BTN + (checking ? ' animate-spin opacity-60' : '')}
          >
            <Icon name="refresh-cw" rail />
          </button>
        )}
        <button
          type="button"
          onClick={(e) =>
            revealTheme(e.currentTarget, () => setTheme(theme === 'dark' ? 'light' : 'dark'))
          }
          title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          aria-label="Toggle theme"
          className={FG_BTN}
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            {theme === 'light' ? (
              <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
            ) : (
              <>
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
              </>
            )}
          </svg>
        </button>
        <button
          type="button"
          title="Keyboard shortcuts [/]"
          aria-label="Keyboard shortcuts"
          onClick={() => window.dispatchEvent(new Event(SHORTCUTS_EVENT))}
          className={FG_BTN}
        >
          <Icon name="keyboard" rail />
        </button>
        {syncHubOn && (
          <button
            type="button"
            title="Sync devices on this network"
            aria-label="Sync devices"
            onClick={() => window.dispatchEvent(new Event(SYNC_EVENT))}
            className={FG_BTN + ' relative' + (syncLive ? ' !text-up' : '')}
          >
            <Icon name="monitor-smartphone" rail />
            <SyncBadge />
          </button>
        )}
        <ProxyDot />
        <button
          type="button"
          title="Data sources (providers, datasets, import)"
          aria-label="Data sources"
          onClick={() => window.dispatchEvent(new Event(DATA_SOURCES_EVENT))}
          className={FG_BTN}
        >
          <Icon name="database" rail />
        </button>
      </div>
    </aside>
  )
}
