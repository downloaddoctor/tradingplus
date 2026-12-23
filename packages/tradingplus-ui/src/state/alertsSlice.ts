import type { StoreApi } from 'zustand'
import { local } from '../data'
import type { AlertLogEntry, PriceAlert } from './types'
import type { AppState } from './store'

// Price alerts and the alert log of the app store (state slice, spread into useStore).
type AlertKeys =
  | 'alertLog'
  | 'addAlertLog'
  | 'clearAlertLog'
  | 'priceAlerts'
  | 'firingAlerts'
  | 'alertEditId'
  | 'setAlertEditId'
  | 'patchPriceAlert'
  | 'untriggerPriceAlert'
  | 'triggerPriceAlert'
  | 'addPriceAlert'
  | 'updatePriceAlert'
  | 'removePriceAlert'

const ALERT_LOG_MAX = 200

function loadAlertLog(): AlertLogEntry[] {
  return local.getArray<AlertLogEntry>('alertLog', []).slice(-ALERT_LOG_MAX)
}

function saveAlertLog(log: AlertLogEntry[]): AlertLogEntry[] {
  local.setArray('alertLog', log, 200)
  return log
}

function loadPriceAlerts(): PriceAlert[] {
  return local.getArray<PriceAlert>('priceAlerts', [])
}

function savePriceAlerts(alerts: PriceAlert[]): PriceAlert[] {
  local.setArray('priceAlerts', alerts)
  return alerts
}

export function alertsSlice(set: StoreApi<AppState>['setState']): Pick<AppState, AlertKeys> {
  return {
    alertLog: loadAlertLog(),
    addAlertLog: (items) =>
      set((state) => {
        if (items.length === 0) return state
        const now = Date.now()
        const added = items.map((it, i) => ({
          id: now + '-' + i + '-' + Math.random().toString(36).slice(2, 6),
          title: it.title,
          symbol: it.symbol,
          kind: it.kind,
          extra: it.extra,
          time: now
        }))
        return { alertLog: saveAlertLog([...state.alertLog, ...added].slice(-ALERT_LOG_MAX)) }
      }),
    clearAlertLog: () => set({ alertLog: saveAlertLog([]) }),
    priceAlerts: loadPriceAlerts(),
    firingAlerts: [],
    alertEditId: null,
    setAlertEditId: (alertEditId) => set({ alertEditId }),
    patchPriceAlert: (id, patch) =>
      set((state) => ({
        priceAlerts: savePriceAlerts(
          state.priceAlerts.map((a) => (a.id === id ? { ...a, ...patch } : a))
        )
      })),
    untriggerPriceAlert: (id) =>
      set((state) => ({ firingAlerts: state.firingAlerts.filter((x) => x !== id) })),
    triggerPriceAlert: (id) =>
      set((state) =>
        state.firingAlerts.includes(id) ? state : { firingAlerts: [...state.firingAlerts, id] }
      ),
    addPriceAlert: (price) =>
      set((state) => ({
        priceAlerts: savePriceAlerts([
          ...state.priceAlerts,
          { id: 'pa' + Date.now() + Math.random(), price, symbol: state.chartSymbol }
        ])
      })),
    updatePriceAlert: (id, price) =>
      set((state) => ({
        priceAlerts: savePriceAlerts(
          state.priceAlerts.map((a) => (a.id === id ? { ...a, price } : a))
        )
      })),
    removePriceAlert: (id) =>
      set((state) => ({
        priceAlerts: savePriceAlerts(state.priceAlerts.filter((a) => a.id !== id)),
        firingAlerts: state.firingAlerts.filter((x) => x !== id)
      }))
  }
}
