import { useSyncExternalStore } from 'react'
import { getCredential, listBrokers, onCredentialChange } from '@tradingplus/data-adapters'
import { brokerName, pickBroker, storedRealized, useTrading } from '../trading/trading'
import { isCurrent, useBrokerAccounts } from '../trading/brokerAccounts'
import { useLoginCash } from '../trading/brokerLayer'
import { groupOf, useOrders } from '../trading/ordersStore'
import { reportAccounts } from '../trading/accountCards'
import { investedOf } from '../trading/tradingLayer'
import { useSplitsFor } from '../trading/splits'
import { DEFAULTS, useTradeSettings } from '../trading/tradeSettings'

export interface AccountRow {
  id: string
  kind: 'demo' | 'real' | 'imported'
  broker?: string
  name: string
  sub: string
  // last known figure of an account that is not shown
  value?: number
  active: boolean
  select: () => void
  // present when the account has trading settings
  settings?: boolean
  // delete or log out, present when the account allows it
  remove?: { label: string; icon: string; warning: string; run: () => void }
}

// changes whenever a broker login is added, removed or switched
const logins = () =>
  listBrokers()
    .map((b) => getCredential(b.id) ?? '')
    .join('|')

/** Every account of the user in one list: picking one makes it the shown account. */
export function useAccountRows(open: boolean): AccountRow[] {
  useSyncExternalStore(onCredentialChange, logins)
  const mode = useTrading((s) => s.mode)
  const setMode = useTrading((s) => s.setMode)
  const demo = useTrading((s) => s.accounts)
  const activeId = useTrading((s) => s.activeId)
  const paper = useTrading((s) => s.paper)
  const picked = useTrading((s) => s.broker)
  const switchAccount = useTrading((s) => s.switchAccount)
  const removeAccount = useTrading((s) => s.removeAccount)
  const capital = useTradeSettings((s) => s.capital)
  const real = useBrokerAccounts((s) => s.accounts)
  const cash = useLoginCash(real, open)
  const switchTo = useBrokerAccounts((s) => s.switchTo)
  const removeLogin = useBrokerAccounts((s) => s.remove)
  const removeReport = useOrders((s) => s.removeReport)
  const imported = useOrders((s) => s.imported && s.all.length > 0)
  const reports = useOrders((s) => s.reports)
  const selected = useOrders((s) => s.selected)
  const broker = useOrders((s) => s.broker)
  const orders = useOrders((s) => s.all)
  const splits = useSplitsFor([...new Set(orders.map((o) => o.sym))].sort())
  const usable = pickBroker(picked)
  const activeBroker = usable ?? picked
  const leaveReports = () => useOrders.getState().setImported(false)
  const showReport = (id: string, name: string) => () => {
    useOrders.getState().select(id, name)
    useOrders.getState().setImported(true)
  }

  const rows: AccountRow[] = demo.map((a) => ({
    id: 'demo:' + a.id,
    kind: 'demo',
    name: a.name,
    sub: 'Demo · ' + a.number,
    value:
      a.id === activeId
        ? capital + paper.realized
        : (a.capital ?? DEFAULTS.capital) + storedRealized(a.id),
    active: !imported && (mode === 'paper' || !usable) && a.id === activeId,
    select: () => {
      leaveReports()
      setMode('paper')
      switchAccount(a.id)
    },
    settings: true,
    remove:
      demo.length > 1
        ? {
            label: 'Delete',
            icon: 'trash-2',
            warning: 'its positions, orders and trade history are deleted. This cannot be undone.',
            run: () => removeAccount(a.id)
          }
        : undefined
  }))
  for (const a of real) {
    rows.push({
      id: 'real:' + a.id,
      kind: 'real',
      broker: a.broker,
      name: a.label,
      sub: 'Real · ' + brokerName(a.broker),
      value: cash[a.id],
      active: !imported && mode === 'live' && activeBroker === a.broker && isCurrent(a),
      select: () => {
        leaveReports()
        switchTo(a.id)
        setMode('live')
      },
      remove: {
        label: 'Log out',
        icon: 'log-out',
        warning: 'the saved login is removed from this device. Nothing changes at the broker.',
        run: () => {
          // leaving the shown account goes back to demo, not silently to another broker
          if (mode === 'live' && activeBroker === a.broker && isCurrent(a)) setMode('paper')
          removeLogin(a.id)
        }
      }
    })
  }
  const list = reportAccounts(reports)
  for (const a of list) {
    const mine = orders.filter(
      (o) =>
        !!o.src && groupOf(o.src, reports[o.src]) === a.id && reports[o.src]?.broker === a.broker
    )
    rows.push({
      id: 'imported:' + a.id + '|' + a.broker,
      kind: 'imported',
      name: a.name,
      sub: 'Imported · ' + a.broker,
      value: investedOf(mine, splits),
      active: imported && selected === a.id && broker === a.broker,
      select: showReport(a.id, a.broker),
      remove: {
        label: 'Delete',
        icon: 'trash-2',
        warning: 'its imported orders are deleted. Import the report again to get them back.',
        run: () => removeReport(a.id, a.broker)
      }
    })
  }
  if (list.length > 1) {
    rows.push({
      id: 'imported:all',
      kind: 'imported',
      name: 'All imported',
      sub: list.length + ' reports',
      value: investedOf(orders, splits),
      active: imported && !selected && !broker,
      select: showReport('', '')
    })
  }
  return rows
}
