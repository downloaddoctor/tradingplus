import { create } from 'zustand'
import { loadKv, saveKv } from '../data/storage'
import { markReady } from '../data/hydration'
import type { Account, Order } from './orders'

const KEY = 'brokerOrders'
const REPORTS_KEY = 'brokerReports'
const SELECTED_KEY = 'brokerSelected'
const BROKER_KEY = 'brokerName'
const IMPORTED_KEY = 'brokerImportedView'

interface OrdersState {
  // every imported order
  all: Order[]
  // the orders of the selected report and broker: what the panel and the chart show
  orders: Order[]
  reports: Record<string, Account>
  // groupOf a report key, '' = all reports
  selected: string
  // broker name, '' = all brokers
  broker: string
  // the Accounts panel shows an imported account instead of the paper / live one
  imported: boolean
  addOrders: (incoming: Order[], account: Account) => void
  select: (selected: string, broker?: string) => void
  setImported: (imported: boolean) => void
  addManual: (order: Order) => void
  removeOrder: (id: string) => void
  // deletes one imported account: its reports and their orders
  removeReport: (group: string, broker: string) => void
  clearOrders: () => void
  /** Device sync: merge keeps both sides' orders, replace takes the other device's state. */
  syncIn: (d: SyncOrders, merge: boolean) => void
}

export interface SyncOrders {
  all: Order[]
  reports: Record<string, Account>
  selected: string
  broker: string
  imported: boolean
}

// reports with the same holder name are one entry (each broker has its own UCC); without a name, by UCC
export const groupOf = (src: string, report?: Account) =>
  report?.name?.trim().replace(/\s+/g, ' ').toLowerCase() || src.slice(src.indexOf(':') + 1) || src

const view = (all: Order[], reports: Record<string, Account>, selected: string, broker: string) =>
  all.filter(
    (o) =>
      (!selected || (!!o.src && groupOf(o.src, reports[o.src]) === selected)) &&
      (!broker || (!!o.src && reports[o.src]?.broker === broker))
  )

export const useOrders = create<OrdersState>((set, get) => ({
  all: [],
  orders: [],
  reports: {},
  selected: '',
  broker: '',
  imported: false,
  addOrders: (incoming, account) => {
    const src = account.broker + ':' + (account.ucc ?? '')
    const map = new Map(get().all.map((o) => [o.id, o]))
    for (const o of incoming) map.set(o.id, { ...o, src })
    const all = [...map.values()].sort((a, b) => a.time - b.time)
    const reports = { ...get().reports, [src]: account }
    const selected = groupOf(src, account)
    const broker = account.broker
    set({
      all,
      reports,
      selected,
      broker,
      imported: true,
      orders: view(all, reports, selected, broker)
    })
    void saveKv(KEY, all)
    void saveKv(REPORTS_KEY, reports)
    void saveKv(SELECTED_KEY, selected)
    void saveKv(BROKER_KEY, broker)
    void saveKv(IMPORTED_KEY, true)
  },
  select: (selected, broker = '') => {
    set({ selected, broker, orders: view(get().all, get().reports, selected, broker) })
    void saveKv(SELECTED_KEY, selected)
    void saveKv(BROKER_KEY, broker)
  },
  setImported: (imported) => {
    set({ imported })
    void saveKv(IMPORTED_KEY, imported)
  },
  addManual: (order) => {
    const all = [...get().all, order].sort((a, b) => a.time - b.time)
    const { reports, selected, broker } = get()
    set({ all, orders: view(all, reports, selected, broker) })
    void saveKv(KEY, all)
  },
  removeOrder: (id) => {
    const all = get().all.filter((o) => o.id !== id)
    const { reports, selected, broker } = get()
    set({ all, orders: view(all, reports, selected, broker) })
    void saveKv(KEY, all)
  },
  removeReport: (group, broker) => {
    const cur = get()
    const gone = new Set(
      Object.entries(cur.reports)
        .filter(([k, r]) => groupOf(k, r) === group && r.broker === broker)
        .map(([k]) => k)
    )
    if (gone.size === 0) return
    const all = cur.all.filter((o) => !o.src || !gone.has(o.src))
    const reports = Object.fromEntries(Object.entries(cur.reports).filter(([k]) => !gone.has(k)))
    // the deleted account was the shown one: show all that are left
    const wasShown = cur.selected === group && cur.broker === broker
    const selected = wasShown ? '' : cur.selected
    const shownBroker = wasShown ? '' : cur.broker
    const imported = cur.imported && all.length > 0
    set({
      all,
      reports,
      selected,
      broker: shownBroker,
      imported,
      orders: view(all, reports, selected, shownBroker)
    })
    void saveKv(KEY, all)
    void saveKv(REPORTS_KEY, reports)
    void saveKv(SELECTED_KEY, selected)
    void saveKv(BROKER_KEY, shownBroker)
    void saveKv(IMPORTED_KEY, imported)
  },
  syncIn: (d, merge) => {
    if (!Array.isArray(d.all)) return
    const cur = get()
    const map = new Map((merge ? cur.all : []).map((o) => [o.id, o]))
    for (const o of d.all) if (o && typeof o.id === 'string' && !map.has(o.id)) map.set(o.id, o)
    const all = [...map.values()].sort((a, b) => a.time - b.time)
    const reports = merge ? { ...d.reports, ...cur.reports } : (d.reports ?? {})
    const selected = merge ? cur.selected : (d.selected ?? '')
    const broker = merge ? cur.broker : (d.broker ?? '')
    const imported = merge ? cur.imported || !!d.imported : !!d.imported
    set({ all, reports, selected, broker, imported, orders: view(all, reports, selected, broker) })
    void saveKv(KEY, all)
    void saveKv(REPORTS_KEY, reports)
    void saveKv(SELECTED_KEY, selected)
    void saveKv(BROKER_KEY, broker)
    void saveKv(IMPORTED_KEY, imported)
  },
  clearOrders: () => {
    set({ all: [], orders: [], reports: {}, selected: '', broker: '', imported: false })
    void saveKv(KEY, [])
    void saveKv(REPORTS_KEY, {})
    void saveKv(SELECTED_KEY, '')
    void saveKv(BROKER_KEY, '')
    void saveKv(IMPORTED_KEY, false)
  }
}))

void Promise.all([
  loadKv<Order[]>(KEY, []),
  loadKv<Record<string, Account>>(REPORTS_KEY, {}),
  loadKv<string>(SELECTED_KEY, ''),
  loadKv<string>(BROKER_KEY, ''),
  loadKv<boolean>(IMPORTED_KEY, false)
]).then(([all, reports, saved, savedBroker, imported]) => {
  // a saved choice that matches no entry would hide every order
  const selected = Object.entries(reports).some(([k, r]) => groupOf(k, r) === saved) ? saved : ''
  const broker = Object.values(reports).some((r) => r.broker === savedBroker) ? savedBroker : ''
  if (all.length)
    useOrders.setState({
      all,
      reports,
      selected,
      broker,
      imported,
      orders: view(all, reports, selected, broker)
    })
  markReady('orders')
})
