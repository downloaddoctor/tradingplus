import { create } from 'zustand'
import { loadKv, saveKv } from '../data/storage'

const KEY = 'tradingSettings'

export interface TradeSettings {
  // paper account starting capital, the base of the available margin
  capital: number
  // quantity the order panel starts with
  qty: number
  product: 'I' | 'D'
  // paper account leverage: margin = trade value / leverage
  leverage: number
  // flat brokerage per executed order, for the estimated charges
  brokerage: number
}

export const DEFAULTS: TradeSettings = {
  capital: 100000,
  qty: 1,
  product: 'I',
  leverage: 1,
  brokerage: 20
}

interface TradeSettingsState extends TradeSettings {
  set: (p: Partial<TradeSettings>) => void
}

export const useTradeSettings = create<TradeSettingsState>((set, get) => ({
  ...DEFAULTS,
  set: (p) => {
    set(p)
    const { capital, qty, product, leverage, brokerage } = get()
    void saveKv(KEY, { capital, qty, product, leverage, brokerage })
  }
}))

void loadKv<TradeSettings>(KEY, DEFAULTS).then((s) =>
  useTradeSettings.setState({ ...DEFAULTS, ...s })
)
