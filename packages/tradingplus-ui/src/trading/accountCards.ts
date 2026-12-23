import { brokerName, useTrading } from './trading'
import type { Broker } from './trading'
import { liveBalance } from './brokerLayer'
import { useTradeSettings } from './tradeSettings'
import { groupOf, useOrders } from './ordersStore'
import { useBrokerAccounts, useCurrentLogin } from './brokerAccounts'
import type { AccountData } from './accountTypes'
import type { AccountSummary } from './tradingLayer'

export type FundsMove = 'deposit' | 'withdraw'

/** What an account shows and allows. Every source fills the same shape, so the UI never asks which source it is. */
export interface AccountCard {
  title: string
  subtitle: string
  badge: string
  // css color of the card
  tone: string
  figureLabel: string
  // undefined until known
  figure: number | undefined
  // fixed currency; without it the currency of ccyFrom (else of the chart symbol) is used
  ccy?: string
  ccyFrom?: string
  canTrade: boolean
  // orders are matched to the chart by its key instead of its symbol
  byChart: boolean
  refresh?: () => void
  // real accounts: send orders on one tap instead of asking to confirm each one
  oneTap?: { on: boolean; set: (on: boolean) => void }
  funds?: { max: number; apply: (move: FundsMove, n: number) => void }
}

// reports write names in capitals
const titleCase = (s: string) =>
  s.toLowerCase().replace(/(^|[\s.-])(\p{L})/gu, (_m, a: string, b: string) => a + b.toUpperCase())

/** One account per report holder and broker. */
export function reportAccounts(
  reports: ReturnType<typeof useOrders.getState>['reports']
): { id: string; broker: string; name: string }[] {
  const out = new Map<string, { id: string; broker: string; name: string }>()
  for (const [key, r] of Object.entries(reports)) {
    const id = groupOf(key, r)
    out.set(id + '|' + r.broker, {
      id,
      broker: r.broker,
      name: r.name ? titleCase(r.name) : r.broker
    })
  }
  return [...out.values()]
}

export function usePaperCard(data: AccountData): AccountCard {
  const paper = useTrading((s) => s.paper)
  const account = useTrading((s) => s.accounts.find((a) => a.id === s.activeId))
  const capital = useTradeSettings((s) => s.capital)
  const cash = capital + paper.realized
  return {
    title: account?.name ?? 'Demo',
    subtitle: 'Standard · ' + (account?.number ?? ''),
    badge: 'Demo',
    tone: 'var(--color-accent)',
    figureLabel: 'Balance',
    // moves with the open P&L like a broker balance; withdraw checks keep using the cash
    figure: liveBalance(cash, data.open) ?? cash,
    ccyFrom: Object.keys(paper.positions)[0],
    canTrade: true,
    byChart: false,
    funds: {
      max: cash,
      apply: (move, n) => {
        const s = useTradeSettings.getState()
        s.set({ capital: s.capital + (move === 'deposit' ? n : -n) })
      }
    }
  }
}

export function useBrokerCard(data: AccountData, broker: Broker): AccountCard {
  const login = useCurrentLogin()
  const setOneTap = useBrokerAccounts((s) => s.setOneTap)
  return {
    title: brokerName(broker),
    subtitle: 'Standard',
    badge: 'Real',
    tone: 'var(--color-up)',
    figureLabel: 'Balance',
    figure: data.balance,
    ccy: 'INR',
    canTrade: true,
    byChart: false,
    refresh: data.refresh,
    oneTap: login ? { on: !!login.oneTap, set: (on) => setOneTap(login.id, on) } : undefined
  }
}

export function useImportedCard(summary: AccountSummary): AccountCard {
  const reports = useOrders((s) => s.reports)
  const selected = useOrders((s) => s.selected)
  const broker = useOrders((s) => s.broker)
  const shown = reportAccounts(reports).filter(
    (a) => (!selected || a.id === selected) && (!broker || a.broker === broker)
  )
  return {
    title: shown.length === 1 ? shown[0].name : 'All accounts',
    subtitle: [...new Set(shown.map((a) => a.broker))].join(', '),
    badge: 'Imported',
    tone: 'var(--color-accent)',
    figureLabel: 'Invested',
    figure: summary.ready ? summary.cost : undefined,
    ccy: 'INR',
    canTrade: false,
    byChart: true
  }
}
